from app.intelligence.messages import MessageBase
from app.intelligence.memory import ContextWindowOperation
from app.intelligence.memory import ContextWindowOperationType


class ContextWindowOperationSlide(ContextWindowOperation):
    """Advances the window forward by dropping the `step` oldest messages and
    keeping everything after them. Preserves the full content of retained
    messages unlike SHRINK, which hard-caps the list length. Use this in
    rolling-window policies where recency matters but the drop amount should be
    predictable and small — e.g. drop one pair of turns at a time. Defaults to
    a step of 1 if not supplied. The first keep_first messages, such as the task a
    subagent was given, are never dropped."""

    def __init__(self, step: int = 1, keep_first: int = 0) -> None:
        self._step = step
        self._keep_first = keep_first

    @property
    def operation_type(self) -> ContextWindowOperationType:
        return ContextWindowOperationType.SLIDE

    def apply(self, messages: list[MessageBase]) -> list[MessageBase]:
        return messages[:self._keep_first] + messages[self._keep_first + self._step:]
