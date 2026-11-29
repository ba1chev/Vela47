from app.intelligence.messages import MessageTool
from app.intelligence.messages import MessageHuman
from app.intelligence.tracing import TracingService
from app.intelligence.memory import CompactToolResultsPolicy
from app.intelligence.memory import ContextWindowOperationType
from app.intelligence.memory import ContextWindowOperationClearToolResults


def tool(name, size):
    return MessageTool(content = "x" * size, tool_call_id = f"c-{name}", name = name)


class TestContextWindowOperationClearToolResults:
    def test_its_type_is_clear_tool_results(self):
        assert ContextWindowOperationClearToolResults(100).operation_type is ContextWindowOperationType.CLEAR_TOOL_RESULTS

    def test_older_results_are_cleared_oldest_first_until_the_rest_fit(self):
        messages = [MessageHuman(content = "task"), tool("a", 500), tool("b", 500), tool("c", 500), tool("d", 100)]
        result = ContextWindowOperationClearToolResults(max_chars = 800, keep_last = 1).apply(messages)
        assert [current.text.startswith("[The result of") for current in result[1:]] == [True, True, False, False]
        assert result[0] is messages[0] and len(result) == len(messages)

    def test_the_newest_results_stay_whole_even_over_the_budget(self):
        messages = [tool("a", 500), tool("b", 500)]
        result = ContextWindowOperationClearToolResults(max_chars = 10, keep_last = 2).apply(messages)
        assert [current.text for current in result] == ["x" * 500, "x" * 500]

    def test_a_cleared_result_keeps_its_call_and_says_how_to_get_it_back(self):
        (cleared, _) = ContextWindowOperationClearToolResults(max_chars = 10, keep_last = 1).apply([tool("fetch_url", 300), tool("b", 5)])
        assert cleared.tool_call_id == "c-fetch_url"
        assert cleared.text == "[The result of fetch_url was removed to save space (300 characters). Call fetch_url again if you need it.]"

    def test_the_original_messages_are_not_changed(self):
        original = tool("a", 300)
        ContextWindowOperationClearToolResults(max_chars = 10, keep_last = 0).apply([original])
        assert original.text == "x" * 300

    def test_clearing_is_recorded_in_the_trace(self):
        tracer = TracingService()
        with tracer.step("Turn 1", "turn"):
            ContextWindowOperationClearToolResults(max_chars = 10, keep_last = 0).apply([tool("a", 300)])
        (cleared,) = [current.payload for current in tracer.events() if current.label == "Tool results cleared"]
        assert cleared["cleared"] == 1 and cleared["saved_characters"] > 0


class TestCompactToolResultsPolicy:
    def test_it_applies_below_capacity_when_the_tool_results_are_over_budget(self):
        policy = CompactToolResultsPolicy(max_tool_chars = 100)
        assert policy.applies([tool("a", 200)], capacity = 10) and not policy.applies([tool("a", 50)], capacity = 10)

    def test_it_clears_without_sliding_while_the_window_has_room(self):
        operations = CompactToolResultsPolicy(max_tool_chars = 100).resolve([tool("a", 200)], capacity = 10)
        assert [current.operation_type for current in operations] == [ContextWindowOperationType.CLEAR_TOOL_RESULTS]

    def test_a_full_window_drops_its_oldest_messages_but_never_the_task(self):
        messages = [MessageHuman(content = "task"), *[MessageHuman(content = str(index)) for index in range(5)]]
        operations = CompactToolResultsPolicy(max_tool_chars = 100, step = 2).resolve(messages, capacity = 6)
        result = operations[-1].apply(messages)
        assert result[0].text == "task" and len(result) < 6
