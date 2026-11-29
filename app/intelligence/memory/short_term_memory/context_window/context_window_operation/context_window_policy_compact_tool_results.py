from math import ceil

from app.intelligence.messages import MessageBase
from app.intelligence.messages import MessageTool
from app.intelligence.memory import ContextWindowPolicy
from app.intelligence.memory import ContextWindowOperation
from app.intelligence.memory import ContextWindowOperationSlide
from app.intelligence.memory import ContextWindowOperationClearToolResults


class CompactToolResultsPolicy(ContextWindowPolicy):
    """Keeps a subagent's window within a budget of characters as well as of messages.
    Once the tool results hold more than max_tool_chars, the older ones are replaced by
    a note (see ContextWindowOperationClearToolResults). Once the window is full, the
    oldest messages are dropped `step` at a time, as SlidingWindowPolicy does, except
    the first: the task the subagent was given never leaves its window."""

    def __init__(self, max_tool_chars: int, keep_last: int = 2, step: int = 2) -> None:
        self._max_tool_chars: int = max_tool_chars
        self._keep_last: int = keep_last
        self._step: int = step

    def _tool_chars(self, messages: list[MessageBase]) -> int:
        return sum(len(current.text) for current in messages if isinstance(current, MessageTool))

    def applies(self, messages: list[MessageBase], capacity: int) -> bool:
        return len(messages) >= capacity or self._tool_chars(messages) > self._max_tool_chars

    def resolve(self, messages: list[MessageBase],
        capacity: int) -> list[ContextWindowOperation]:
        operations: list[ContextWindowOperation] = []
        if self._tool_chars(messages) > self._max_tool_chars:
            operations.append(ContextWindowOperationClearToolResults(self._max_tool_chars, self._keep_last))
        if len(messages) >= capacity:
            steps = max(1, ceil((len(messages) - capacity + 1) / self._step))
            operations.append(ContextWindowOperationSlide(step = self._step * steps, keep_first = 1))
        return operations
