import pytest

from app.intelligence.messages import MessageTool
from app.intelligence.tracing import TracingService
from app.intelligence.middleware import MiddlewareToolResultLimit


class TestMiddlewareToolResultLimit:
    def test_a_result_within_the_limit_is_left_alone(self):
        message = MessageTool(content = "x" * 10, tool_call_id = "c1", name = "read_file")
        MiddlewareToolResultLimit(10).process(message)
        assert message.content == "x" * 10

    def test_a_longer_result_is_cut_and_says_so(self):
        message = MessageTool(content = "x" * 50, tool_call_id = "c1", name = "read_file")
        MiddlewareToolResultLimit(20).process(message)
        assert message.content.startswith("x" * 19 + "…")
        assert "cut to 20 of its 50 characters" in message.content

    def test_a_cut_is_recorded_in_the_trace(self):
        tracer = TracingService()
        with tracer.step("read_file", "tool"):
            MiddlewareToolResultLimit(20).process(MessageTool(content = "x" * 50, tool_call_id = "c1", name = "read_file"))
        (cut,) = [current.payload for current in tracer.events() if current.label == "Result cut"]
        assert cut["characters"] == 50 and cut["max_chars"] == 20

    def test_the_limit_must_allow_something(self):
        with pytest.raises(ValueError):
            MiddlewareToolResultLimit(0)
