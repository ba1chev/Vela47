from typing import Callable, Optional

from app.intelligence.messages import MessageTool
from app.intelligence.security import SecurityMonitor
from app.intelligence.middleware import MiddlewareBase
from app.intelligence.security import SecurityPromptType


class MiddlewareToolResultInspection(MiddlewareBase[MessageTool]):
    """Inspects a successful tool result for the threat its tool names, through a
    SecurityMonitor that reports to the run's tracer. Every tool result passes through
    ToolExecutor, so this is the one place that sees what a page, a search or a document
    said before a model reads it. Monitor mode: the result is never changed.

    threat_of maps a tool's name to the threat its results may carry, or None for a tool
    whose results come from nowhere outside the run, such as a calculator."""

    def __init__(self, security_monitor: SecurityMonitor,
        threat_of: Callable[[str], Optional[SecurityPromptType]]) -> None:
        self._security_monitor: SecurityMonitor = security_monitor
        self._threat_of: Callable[[str], Optional[SecurityPromptType]] = threat_of

    def process(self, target: MessageTool) -> None:
        if target.status != "success":
            return
        threat = self._threat_of(target.name or "")
        if threat is not None:
            self._security_monitor.inspect(threat, target.text, target.name or "tool")
