from app.intelligence.text import shorten
from app.intelligence.messages import MessageTool
from app.intelligence.middleware import MiddlewareBase
from app.intelligence.tracing import current_tracing_service


class MiddlewareToolResultLimit(MiddlewareBase[MessageTool]):
    """Caps how long one tool result may be before a model reads it. Each tool already
    bounds what it returns, a page at a time or so many lines; this is the limit that
    holds whatever a tool returns, so a single result can never take the context window
    of a small model. A cut result says so, with its full length, so the model knows to
    ask for less, and the cut is recorded in the trace."""

    def __init__(self, max_chars: int) -> None:
        if max_chars < 1:
            raise ValueError("A tool result must be allowed at least one character.")
        self._max_chars: int = max_chars

    def process(self, target: MessageTool) -> None:
        text = target.text
        if len(text) <= self._max_chars:
            return
        target.content = (
            shorten(text, self._max_chars)
            + f"\n\n(This result was cut to {self._max_chars} of its {len(text)} characters. Ask for a smaller part.)"
        )
        current_tracing_service().record("Result cut", "tool", {
            "detail": f"{target.name} returned {len(text)} characters, cut to {self._max_chars}",
            "tool": target.name,
            "characters": len(text),
            "max_chars": self._max_chars
        })
