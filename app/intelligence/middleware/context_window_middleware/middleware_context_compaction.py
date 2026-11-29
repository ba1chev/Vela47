from app.intelligence.memory import ContextWindow
from app.intelligence.middleware import MiddlewareBase
from app.intelligence.memory import CompactToolResultsPolicy


class MiddlewareContextCompaction(MiddlewareBase[ContextWindow]):
    """Injects a CompactToolResultsPolicy into the ContextWindow before each update, so a
    subagent's prompt stays within a budget of characters, not only of messages: older
    tool results are replaced by a note once they hold more than max_tool_chars, the
    keep_last newest stay whole, and a full window drops its oldest messages but never
    the task. Only the window is compacted; the memory keeps every result, so probes
    still read what the subagent actually saw:
    MiddlewareContextCompaction(max_tool_chars=12_000, keep_last=2)."""

    def __init__(self, max_tool_chars: int, keep_last: int = 2, step: int = 2) -> None:
        self._policy = CompactToolResultsPolicy(max_tool_chars = max_tool_chars, keep_last = keep_last, step = step)

    def process(self, target: ContextWindow) -> None:
        target.set_policy(self._policy)
        target.update()
