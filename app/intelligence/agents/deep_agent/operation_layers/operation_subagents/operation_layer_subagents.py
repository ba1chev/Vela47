import time
import contextvars
from typing import Optional
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait

from app.intelligence.sandbox import SandboxSlot
from app.intelligence.agents import OperationType
from app.intelligence.agents import OperationTask
from app.intelligence.messages import MessageHuman
from app.intelligence.tracing import TraceEventType
from app.intelligence.sandbox import SandboxPoolBase
from app.intelligence.agents import OperationContext
from app.intelligence.tools import ToolMessageWorker
from app.intelligence.agents import OperationSubagent
from app.intelligence.security import SecurityMonitor
from app.intelligence.agents import A2AInteractionType
from app.intelligence.agents import A2AInteractionBase
from app.intelligence.agents import OperationLayerBase
from app.intelligence.tracing import TracingServiceNull
from app.intelligence.tracing import TracingServiceBase
from app.intelligence.security import SecurityPromptType
from app.intelligence.agents import A2AInteractionFactory
from app.intelligence.agents import OperationSubagentType
from app.intelligence.agents import SUBAGENT_TASK_TEMPLATE
from app.intelligence.agents import OperationSubagentResult
from app.intelligence.agents import ISOLATED_SUBAGENT_TYPES
from app.intelligence.agents import OperationSubagentPeering
from app.intelligence.agents import WORKSPACE_SUBAGENT_TYPES
from app.intelligence.agents import SUBAGENT_INPUTS_TEMPLATE
from app.intelligence.agents import A2AInteractionFactoryBase
from app.intelligence.agents import OperationSubagentFactoryBase
from app.intelligence.agents import SUBAGENT_PEER_MESSAGE_TEMPLATE
from app.intelligence.agents import SUBAGENT_INPUT_REPORT_TEMPLATE


class OperationSubagentsLayer(OperationLayerBase):
    """Runs one freshly built subagent per task in a leased sandbox slot and collects its
    report and the evidence its probes gathered. Tasks run as a dependency graph: up to
    max_parallel at once, each as soon as the tasks it depends on have finished, with
    their reports (inspected for poisoning) above its instruction. A task whose
    dependency failed is not run. A failure, a full pool included, becomes an error
    result, and every slot is released in a finally block.

    With a peering, the last subagent of each type that can be messaged stays alive
    with its slot until the layer ends, and a later subagent of a messaging type gets a
    message_worker tool reaching it through an A2A interaction. Only workspace tasks,
    which run one at a time, touch kept subagents, and only they let them go for a slot."""

    REPORT_CHARS = 2000

    def __init__(self, subagent_factory: OperationSubagentFactoryBase,
        sandbox_pool: SandboxPoolBase,
        tracing_service: Optional[TracingServiceBase] = None,
        peering: Optional[OperationSubagentPeering] = None,
        interaction_factory: Optional[A2AInteractionFactoryBase] = None,
        max_parallel: int = 3) -> None:
        if max_parallel < 1:
            raise ValueError("At least one task must be able to run.")
        self._max_parallel: int = max_parallel
        self._subagent_factory: OperationSubagentFactoryBase = subagent_factory
        self._sandbox_pool: SandboxPoolBase = sandbox_pool
        self._tracing_service: TracingServiceBase = (
            tracing_service
            if tracing_service is not None
            else TracingServiceNull()
        )
        self._peering: Optional[OperationSubagentPeering] = peering
        self._interaction_factory: A2AInteractionFactoryBase = (
            interaction_factory
            if interaction_factory is not None
            else A2AInteractionFactory()
        )

    @property
    def operation_type(self) -> OperationType:
        return OperationType.SUBAGENTS

    def _message(self, task: OperationTask, inputs: str) -> MessageHuman:
        if not task.goal:
            return MessageHuman(content = inputs + task.instruction)
        return MessageHuman(content = inputs + SUBAGENT_TASK_TEMPLATE.format(instruction = task.instruction, goal = task.goal))

    def _inputs(self, task: OperationTask, tasks: list[OperationTask],
        results: dict[str, OperationSubagentResult]) -> str:
        if not task.depends_on or task.subagent_type in ISOLATED_SUBAGENT_TYPES:
            return ""
        positions = {current.id: position for position, current in enumerate(tasks)}
        monitor = SecurityMonitor(self._tracing_service)
        reports = []
        for current_id in task.depends_on:
            dependency, result = tasks[positions[current_id]], results[current_id]
            content = result.content if len(result.content) <= self.REPORT_CHARS else result.content[:self.REPORT_CHARS - 1].rstrip() + "…"
            monitor.inspect(SecurityPromptType.POISONING, content, f"the report of step {positions[current_id] + 1}")
            reports.append("\n".join([
                SUBAGENT_INPUT_REPORT_TEMPLATE.format(
                    number = positions[current_id] + 1, subagent_type = dependency.subagent_type.name,
                    instruction = dependency.instruction, status = result.status, content = content
                ),
                *(f"Checked by the system: {current_fact}" for current_fact in result.evidence)
            ]))
        self._tracing_service.record("Inputs", "subagent", {
            "detail": "reports of step(s) " + ", ".join(str(positions[current] + 1) for current in task.depends_on),
            "steps": [positions[current] + 1 for current in task.depends_on],
            "reports": reports
        })
        return SUBAGENT_INPUTS_TEMPLATE.format(reports = "\n\n".join(reports))

    def _release(self, slot: SandboxSlot) -> None:
        self._sandbox_pool.release(slot)
        self._tracing_service.emit(
            TraceEventType.SANDBOX_RELEASED,
            f"slot {slot.id}",
            {
                "slot": slot.id,
                "reference": slot.reference,
                "available": self._sandbox_pool.available,
                "detail": f"{slot.reference or 'slot ' + str(slot.id)} back in the pool, {self._sandbox_pool.available} free"
            }
        )

    def _acquire(self, task: OperationTask,
        authors: dict[OperationSubagentType, tuple[OperationSubagent, SandboxSlot]]) -> SandboxSlot:
        try:
            return self._sandbox_pool.acquire()
        except RuntimeError as error:
            if not authors or task.subagent_type not in WORKSPACE_SUBAGENT_TYPES:
                raise
            self._tracing_service.record("Pool exhausted", "sandbox", {
                "detail": f"no free slot, so {len(authors)} kept author(s) give theirs back",
                "error": str(error),
                "authors": [current_type.name for current_type in authors]
            })
        for _, current_slot in authors.values():
            self._release(current_slot)
        authors.clear()
        return self._sandbox_pool.acquire()

    def _interaction(self, author_slot: SandboxSlot, slot: SandboxSlot) -> A2AInteractionBase:
        if self._peering.interaction_type is A2AInteractionType.DOCKER:
            return self._interaction_factory.create(
                A2AInteractionType.DOCKER,
                left_container = author_slot.reference,
                right_container = slot.reference
            )
        return self._interaction_factory.create(self._peering.interaction_type)

    def _exchange(self, interaction: A2AInteractionBase, sender: OperationSubagentType,
        receiver: OperationSubagentType, message: str) -> str:
        with self._tracing_service.span(
            TraceEventType.A2A_STARTED,
            TraceEventType.A2A_FINISHED,
            f"{sender.name} → {receiver.name}",
            {"interaction": interaction.interaction_type.value, "message": message}
        ) as span:
            try:
                interaction.establish_connection()
                content = SUBAGENT_PEER_MESSAGE_TEMPLATE.format(sender = sender.name, message = message)
                reply = interaction.send(interaction.right, MessageHuman(content = content))
            except Exception as e:
                span["status"] = "error"
                span["result"] = str(e)
                raise
            span["status"] = "success"
            span["result"] = reply.content
        return reply.content

    def _peer_of(self, task: OperationTask, slot: SandboxSlot,
        authors: dict[OperationSubagentType, tuple[OperationSubagent, SandboxSlot]]
    ) -> tuple[Optional[A2AInteractionBase], Optional[ToolMessageWorker]]:
        if self._peering is None or task.subagent_type not in self._peering.peers:
            return None, None
        peer_type = self._peering.peers[task.subagent_type]
        if peer_type not in authors:
            return None, None

        author, author_slot = authors[peer_type]
        interaction = self._interaction(author_slot, slot)
        interaction.append_left(author)
        peer_tool = ToolMessageWorker(
            send = lambda message: self._exchange(interaction, task.subagent_type, peer_type, message),
            peer_name = peer_type.name,
            max_messages = self._peering.max_messages
        )
        return interaction, peer_tool

    def _exchanges(self, peer_tool: Optional[ToolMessageWorker]) -> list[str]:
        if peer_tool is None or peer_tool.delivered == 0:
            return []
        return [
            f"The system carried {peer_tool.delivered} message(s) from this step to the "
            f"{peer_tool.peer_name} worker and its answer(s) back."
        ]

    def _keep(self, task: OperationTask, subagent: OperationSubagent, slot: SandboxSlot,
        authors: dict[OperationSubagentType, tuple[OperationSubagent, SandboxSlot]]) -> bool:
        if self._peering is None or task.subagent_type not in self._peering.peers.values():
            return False
        if task.subagent_type in authors:
            self._release(authors[task.subagent_type][1])
        authors[task.subagent_type] = (subagent, slot)
        self._tracing_service.record("Kept as author", "sandbox", {
            "detail": f"{task.subagent_type.name} keeps {slot.reference or 'slot ' + str(slot.id)} so a later step can message it",
            "subagent": task.subagent_type.name,
            "slot": slot.id
        })
        return True

    def _failed(self, task: OperationTask, content: str) -> OperationSubagentResult:
        return OperationSubagentResult(task_id = task.id, subagent_type = task.subagent_type, content = content, status = "error")

    def _run_task(self, task: OperationTask, run_id: str,
        authors: dict[OperationSubagentType, tuple[OperationSubagent, SandboxSlot]], inputs: str) -> OperationSubagentResult:
        try:
            slot = self._acquire(task, authors)
        except RuntimeError as error:
            self._tracing_service.record("No free slot", "sandbox", {
                "detail": f"{task.subagent_type.name} could not run: {error}",
                "status": "error",
                "error": str(error)
            })
            return self._failed(task, f"This step could not run: {error}")
        self._tracing_service.emit(
            TraceEventType.SANDBOX_ACQUIRED,
            f"slot {slot.id}",
            {
                "slot": slot.id,
                "reference": slot.reference,
                "pool": type(self._sandbox_pool).__name__,
                "available": self._sandbox_pool.available,
                "task_id": task.id,
                "detail": f"{slot.reference or 'slot ' + str(slot.id)} leased for {task.subagent_type.name}, {self._sandbox_pool.available} free"
            }
        )
        kept = False
        try:
            with self._tracing_service.span(
                TraceEventType.SUBAGENT_STARTED,
                TraceEventType.SUBAGENT_FINISHED,
                task.subagent_type.name,
                {"task_id": task.id, "slot": slot.id, "instruction": task.instruction}
            ) as span:
                interaction: Optional[A2AInteractionBase] = None
                try:
                    sandbox_env = self._sandbox_pool.env_for(slot, run_id)
                    self._tracing_service.record("Workspace", "sandbox", {
                        "detail": f"{type(sandbox_env).__name__} {sandbox_env.identifier}, {len(sandbox_env.list_files())} file(s) already there",
                        "environment": type(sandbox_env).__name__,
                        "identifier": sandbox_env.identifier,
                        "run_id": run_id,
                        "files": sandbox_env.list_files()
                    })
                    interaction, peer_tool = self._peer_of(task, slot, authors)
                    if peer_tool is not None:
                        self._tracing_service.record("Peer", "a2a", {
                            "detail": f"can message the {peer_tool.peer_name} worker up to {peer_tool.max_messages} time(s) over {interaction.interaction_type.value}",
                            "peer": peer_tool.peer_name,
                            "interaction": interaction.interaction_type.value,
                            "max_messages": peer_tool.max_messages
                        })
                    subagent = self._subagent_factory.create(task.subagent_type, sandbox_env, peer_tool = peer_tool)
                    if interaction is not None:
                        interaction.append_right(subagent)
                    response = subagent.execute(self._message(task, inputs))
                    evidence = subagent.evidence + self._exchanges(peer_tool)
                    content = (
                        response.content
                        if isinstance(response.content, str)
                        else str(response.content)
                    )
                    status = "success"
                except Exception as e:
                    content = str(e)
                    evidence = []
                    status = "error"
                finally:
                    if interaction is not None:
                        interaction.close_connection()
                span["status"] = status
                span["result"] = content
                span["evidence"] = evidence
            kept = status == "success" and self._keep(task, subagent, slot, authors)
            return OperationSubagentResult(
                task_id = task.id,
                subagent_type = task.subagent_type,
                content = content,
                evidence = evidence,
                status = status
            )
        finally:
            if not kept:
                self._release(slot)

    def _dependencies(self, tasks: list[OperationTask]) -> dict[str, list[str]]:
        return {
            current.id: current.depends_on if current.depends_on is not None else [tasks[position - 1].id] * (position > 0)
            for position, current in enumerate(tasks)
        }

    def _timed(self, task: OperationTask, run_id: str,
        authors: dict[OperationSubagentType, tuple[OperationSubagent, SandboxSlot]], inputs: str) -> tuple[OperationSubagentResult, float]:
        started = time.perf_counter()
        result = self._run_task(task, run_id, authors, inputs)
        return result, time.perf_counter() - started

    def _skipped(self, task: OperationTask, failed: OperationTask, number: int) -> OperationSubagentResult:
        self._tracing_service.record(f"{task.subagent_type.name} not run", "subagent", {
            "detail": f"it builds on step {number} ({failed.subagent_type.name}), which failed",
            "status": "error",
            "error": f"step {number} failed"
        })
        return self._failed(task, f"Not run: this step builds on step {number} ({failed.subagent_type.name}), which failed.")

    def execute(self, context: OperationContext) -> None:
        authors: dict[OperationSubagentType, tuple[OperationSubagent, SandboxSlot]] = {}
        tasks = context.tasks
        positions = {current.id: position for position, current in enumerate(tasks)}
        dependencies = self._dependencies(tasks)
        results: dict[str, OperationSubagentResult] = {}
        durations: dict[str, float] = {}
        pending = list(tasks)
        running: dict[Future, OperationTask] = {}
        started = time.perf_counter()
        try:
            with ThreadPoolExecutor(max_workers = self._max_parallel) as executor:
                while pending or running:
                    for current_task in list(pending):
                        waits_for = dependencies[current_task.id]
                        failed = next((current for current in waits_for if current in results and results[current].status == "error"), None)
                        if failed is not None:
                            results[current_task.id] = self._skipped(current_task, tasks[positions[failed]], positions[failed] + 1)
                            pending.remove(current_task)
                        elif all(current in results for current in waits_for) and len(running) < self._max_parallel:
                            inputs = self._inputs(current_task, tasks, results)
                            running[executor.submit(
                                contextvars.copy_context().run, self._timed, current_task, context.run_id, authors, inputs
                            )] = current_task
                            pending.remove(current_task)
                    if not running:
                        break
                    done, _ = wait(running, return_when = FIRST_COMPLETED)
                    for current_future in done:
                        current_task = running.pop(current_future)
                        results[current_task.id], durations[current_task.id] = current_future.result()
        finally:
            for _, current_slot in authors.values():
                self._release(current_slot)

        wall = time.perf_counter() - started
        busy = sum(durations.values())
        context.results = [results[current.id] for current in tasks if current.id in results]
        self._tracing_service.record("Schedule", "subagent", {
            "detail": f"{len(durations)} task(s) took {busy:.1f}s of work in {wall:.1f}s, {busy / wall if wall else 1:.2f}x",
            "max_parallel": self._max_parallel,
            "work_seconds": round(busy, 3),
            "wall_seconds": round(wall, 3),
            "speedup": round(busy / wall, 3) if wall else 1.0,
            "durations": {str(positions[current] + 1): round(value, 3) for current, value in durations.items()}
        })
