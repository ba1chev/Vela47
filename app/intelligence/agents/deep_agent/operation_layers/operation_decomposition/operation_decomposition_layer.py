from uuid import uuid4
from typing import Any, Optional
from app.intelligence.agents import OperationStep
from app.intelligence.agents import OperationType
from app.intelligence.agents import OperationTask
from app.intelligence.agents import OperationContext
from app.intelligence.agents import OperationLayerBase
from app.intelligence.agents import OperationSubagentType
from app.intelligence.tracing import current_tracing_service

WORKSPACE_SUBAGENT_TYPES = {OperationSubagentType.CODE, OperationSubagentType.TEST, OperationSubagentType.REVIEW}
ISOLATED_SUBAGENT_TYPES = {OperationSubagentType.RESEARCH}


class OperationDecompositionLayer(OperationLayerBase):
    """Turns the plan's steps into dispatchable tasks, one per step, with stable ids, the
    instruction frozen verbatim, the user's goal attached and the tasks each one waits
    for. No model call: the planner already decided the work.

    The dependencies the planner wrote are held to three rules, so the tasks form a
    graph that is acyclic by construction and safe to run concurrently. A step depends
    only on earlier steps, and on the previous one when the planner wrote nothing. Steps
    that change the shared workspace (CODE, TEST, REVIEW) always follow the one before
    them of that kind. RESEARCH depends on nothing: it reads the web, and a report
    handed to it would let a link injected elsewhere become an address it may fetch."""

    @property
    def operation_type(self) -> OperationType:
        return OperationType.DECOMPOSITION

    def _dependencies(self, steps: list[OperationStep]) -> tuple[list[list[int]], list[dict[str, Any]]]:
        positions = {}
        for position, current_step in enumerate(steps):
            positions.setdefault(current_step.index, position)

        dependencies: list[list[int]] = []
        changes: list[dict[str, Any]] = []
        last_workspace: Optional[int] = None
        for position, current_step in enumerate(steps):
            if current_step.depends_on is None:
                kept = [position - 1] if position > 0 else []
            else:
                earlier = {
                    current_index: positions[current_index] for current_index in current_step.depends_on
                    if current_index in positions and positions[current_index] < position
                }
                kept = sorted(set(earlier.values()))
                dropped = sorted(set(current_step.depends_on) - set(earlier))
                if dropped:
                    changes.append({"step": position, "rule": "only earlier steps", "dropped": dropped})
            if current_step.subagent_type in WORKSPACE_SUBAGENT_TYPES:
                if last_workspace is not None and last_workspace not in kept:
                    kept = sorted([*kept, last_workspace])
                    changes.append({"step": position, "rule": "workspace in order", "added": last_workspace})
                last_workspace = position
            if current_step.subagent_type in ISOLATED_SUBAGENT_TYPES and kept:
                changes.append({"step": position, "rule": "research reads no reports", "dropped": kept})
                kept = []
            dependencies.append(kept)
        return dependencies, changes

    def execute(self, context: OperationContext) -> None:
        if context.plan is None:
            return

        goal = context.goal.content if isinstance(context.goal.content, str) else str(context.goal.content)
        steps = context.plan.steps
        dependencies, changes = self._dependencies(steps)
        ids = [str(uuid4()) for _ in steps]
        context.tasks = [
            OperationTask(
                id = ids[position],
                step_index = current_step.index,
                subagent_type = current_step.subagent_type,
                instruction = current_step.description,
                goal = goal,
                depends_on = [ids[current] for current in dependencies[position]]
            )
            for position, current_step in enumerate(steps)
        ]
        current_tracing_service().record("Tasks", "planning", {
            "detail": f"{len(context.tasks)} task(s), {sum(not current for current in dependencies)} free to start at once",
            "tasks": [current.model_dump(mode = "json") for current in context.tasks],
            "edges": [[current_dependency, position] for position, current in enumerate(dependencies) for current_dependency in current],
            "changes": changes
        })
