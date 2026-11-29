from app.intelligence.messages import MessageHuman
from app.intelligence.memory import ContextWindowOperationType
from app.intelligence.memory import ContextWindowOperationSlide


def make_messages(*contents):
    return [MessageHuman(content = c) for c in contents]


class TestSlide:
    def test_drops_first_step(self):
        msgs = make_messages("a", "b", "c", "d")
        result = ContextWindowOperationSlide(step = 2).apply(msgs)
        assert len(result) == 2
        assert result[0].content == "c"

    def test_default_step_one(self):
        msgs = make_messages("a", "b", "c")
        result = ContextWindowOperationSlide().apply(msgs)
        assert len(result) == 2
        assert result[0].content == "b"

    def test_slide_entire_list(self):
        msgs = make_messages("a", "b")
        result = ContextWindowOperationSlide(step = 2).apply(msgs)
        assert result == []

    def test_operation_type(self):
        assert ContextWindowOperationSlide().operation_type == ContextWindowOperationType.SLIDE


    def test_the_first_messages_can_be_kept(self):
        result = ContextWindowOperationSlide(step = 2, keep_first = 1).apply(make_messages("task", "b", "c", "d"))
        assert [current.content for current in result] == ["task", "d"]
