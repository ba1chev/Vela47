from app.intelligence.messages import MessageBase
from app.intelligence.messages import MessageTool
from app.intelligence.memory import ContextWindowOperation
from app.intelligence.tracing import current_tracing_service
from app.intelligence.memory import ContextWindowOperationType

CLEARED_TOOL_RESULT = "[The result of {name} was removed to save space ({characters} characters). Call {name} again if you need it.]"


class ContextWindowOperationClearToolResults(ContextWindowOperation):
    """Replaces the text of older tool results with a one-line note, oldest first, until
    all tool results together fit in max_chars. The keep_last newest results stay whole,
    and every message stays in place, so each tool call keeps its result and the model
    still sees what it did and that it can ask again. Tool results are what grow a
    subagent's prompt: a page or a file can be thousands of characters, read once and
    then carried through every later turn. The messages are copied, never changed."""

    def __init__(self, max_chars: int, keep_last: int = 2) -> None:
        self._max_chars: int = max_chars
        self._keep_last: int = keep_last

    @property
    def operation_type(self) -> ContextWindowOperationType:
        return ContextWindowOperationType.CLEAR_TOOL_RESULTS

    def apply(self, messages: list[MessageBase]) -> list[MessageBase]:
        tool_positions = [index for index, current in enumerate(messages) if isinstance(current, MessageTool)]
        total = sum(len(messages[index].text) for index in tool_positions)
        clearable = tool_positions[:max(0, len(tool_positions) - self._keep_last)]
        result = list(messages)
        cleared, saved = 0, 0
        for index in clearable:
            if total <= self._max_chars:
                break
            original = messages[index]
            note = CLEARED_TOOL_RESULT.format(name = original.name or "the tool", characters = len(original.text))
            result[index] = original.model_copy(update = {"content": note})
            total -= len(original.text) - len(note)
            cleared, saved = cleared + 1, saved + len(original.text) - len(note)
        if cleared:
            current_tracing_service().record("Tool results cleared", "memory", {
                "detail": f"{cleared} older tool result(s) replaced by a note, {saved} characters saved",
                "cleared": cleared,
                "saved_characters": saved,
                "remaining_characters": total,
                "max_chars": self._max_chars
            })
        return result
