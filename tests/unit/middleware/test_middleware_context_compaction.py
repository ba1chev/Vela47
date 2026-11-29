from app.intelligence.memory import ContextWindow
from app.intelligence.messages import MessageType
from app.intelligence.memory import ShortTermMemory
from app.intelligence.middleware import MiddlewareContextCompaction


def make_window(tool_results, max_size = 24):
    memory = ShortTermMemory()
    memory.append_message("task", MessageType.HUMAN_MESSAGE)
    for index, size in enumerate(tool_results):
        memory.append_message("call", MessageType.AI_MESSAGE)
        memory.append_message("x" * size, MessageType.TOOL_MESSAGE, tool_call_id = f"c{index}", name = "fetch_url")
    return ContextWindow(memory = memory, max_window_size = max_size)


class TestMiddlewareContextCompaction:
    def test_tool_results_over_the_budget_are_cleared_but_the_newest_kept(self):
        window = make_window([4000, 4000, 4000, 4000])
        MiddlewareContextCompaction(max_tool_chars = 9000, keep_last = 2).process(window)
        tools = [current.text for current in window.build() if current.type is MessageType.TOOL_MESSAGE]
        assert [current.startswith("[The result") for current in tools] == [True, True, False, False]

    def test_a_window_within_the_budget_is_left_as_it_is(self):
        window = make_window([100, 100])
        MiddlewareContextCompaction(max_tool_chars = 9000).process(window)
        assert all(not current.text.startswith("[The result") for current in window.build())

    def test_a_full_window_keeps_its_task(self):
        window = make_window([10] * 6, max_size = 8)
        MiddlewareContextCompaction(max_tool_chars = 9000, step = 2).process(window)
        assert window.build()[0].text == "task" and window.size() < 13
