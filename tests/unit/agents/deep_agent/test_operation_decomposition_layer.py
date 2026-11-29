from app.intelligence.agents import OperationPlan
from app.intelligence.agents import OperationStep
from app.intelligence.agents import OperationType
from app.intelligence.messages import MessageHuman
from app.intelligence.tracing import TracingService
from app.intelligence.agents import OperationContext
from app.intelligence.agents import OperationSubagentType
from app.intelligence.agents import OperationDecompositionLayer


def make_context(*types):
    return OperationContext(
        goal = MessageHuman(content = "goal"),
        plan = OperationPlan(
            goal = "goal",
            steps = [OperationStep(index = i, description = f"step {i}", subagent_type = t)
                for i, t in enumerate(types)]
        )
    )


class TestOperationDecompositionLayer:
    def test_its_type_is_decomposition(self):
        assert OperationDecompositionLayer().operation_type is OperationType.DECOMPOSITION

    def test_one_task_per_step(self):
        context = make_context(OperationSubagentType.CODE, OperationSubagentType.TEST)
        OperationDecompositionLayer().execute(context)
        assert len(context.tasks) == 2

    def test_task_ids_are_unique(self):
        context = make_context(*[OperationSubagentType.CODE] * 5)
        OperationDecompositionLayer().execute(context)
        assert len({task.id for task in context.tasks}) == 5

    def test_the_step_index_is_carried_over(self):
        context = make_context(OperationSubagentType.CODE, OperationSubagentType.REVIEW)
        OperationDecompositionLayer().execute(context)
        assert [task.step_index for task in context.tasks] == [0, 1]

    def test_the_subagent_type_is_carried_over(self):
        context = make_context(OperationSubagentType.RESEARCH, OperationSubagentType.TEST)
        OperationDecompositionLayer().execute(context)
        assert [task.subagent_type for task in context.tasks] == [
            OperationSubagentType.RESEARCH, OperationSubagentType.TEST]

    def test_the_description_becomes_the_instruction(self):
        context = make_context(OperationSubagentType.CODE)
        OperationDecompositionLayer().execute(context)
        assert context.tasks[0].instruction == "step 0"

    def test_no_plan_produces_no_tasks_rather_than_an_error(self):
        context = OperationContext(goal = MessageHuman(content = "goal"))
        OperationDecompositionLayer().execute(context)
        assert context.tasks == []

    def test_every_task_carries_the_users_goal(self):
        context = make_context(OperationSubagentType.RESEARCH, OperationSubagentType.CODE)
        OperationDecompositionLayer().execute(context)
        assert [current.goal for current in context.tasks] == ["goal", "goal"]


def make_graph(*steps):
    return OperationContext(
        goal = MessageHuman(content = "goal"),
        plan = OperationPlan(goal = "goal", steps = [
            OperationStep(index = index, description = f"step {index}", subagent_type = current_type, depends_on = depends_on)
            for index, (current_type, depends_on) in enumerate(steps)
        ])
    )


def edges(context):
    positions = {current.id: position for position, current in enumerate(context.tasks)}
    return [[positions[current] for current in task.depends_on] for task in context.tasks]


R, C, T, V = OperationSubagentType.RESEARCH, OperationSubagentType.CODE, OperationSubagentType.TEST, OperationSubagentType.REVIEW


class TestOperationDecompositionLayerGraph:
    def test_a_step_without_dependencies_waits_for_the_one_before_it(self):
        context = make_graph((R, []), (C, None))
        OperationDecompositionLayer().execute(context)
        assert edges(context) == [[], [0]]

    def test_steps_the_planner_made_independent_start_together(self):
        context = make_graph((R, []), (R, []), (C, [0, 1]))
        OperationDecompositionLayer().execute(context)
        assert edges(context) == [[], [], [0, 1]]

    def test_only_earlier_steps_can_be_depended_on(self):
        context = make_graph((C, [1]), (T, [0, 7]))
        tracer = TracingService()
        with tracer.step("Decomposition", "planning"):
            OperationDecompositionLayer().execute(context)
        assert edges(context) == [[], [0]]
        (tasks,) = [current.payload for current in tracer.events() if current.label == "Tasks"]
        assert {"step": 0, "rule": "only earlier steps", "dropped": [1]} in tasks["changes"]
        assert {"step": 1, "rule": "only earlier steps", "dropped": [7]} in tasks["changes"]

    def test_workspace_steps_always_follow_the_one_before_them(self):
        context = make_graph((C, []), (R, []), (T, []), (V, []))
        OperationDecompositionLayer().execute(context)
        assert edges(context) == [[], [], [0], [2]]

    def test_research_never_depends_on_another_step(self):
        context = make_graph((R, []), (R, [0]))
        OperationDecompositionLayer().execute(context)
        assert edges(context) == [[], []]

    def test_dependencies_refer_to_the_planners_indexes(self):
        context = OperationContext(goal = MessageHuman(content = "goal"), plan = OperationPlan(goal = "goal", steps = [
            OperationStep(index = 5, description = "code", subagent_type = C, depends_on = []),
            OperationStep(index = 9, description = "test", subagent_type = T, depends_on = [5])
        ]))
        OperationDecompositionLayer().execute(context)
        assert edges(context) == [[], [0]]
