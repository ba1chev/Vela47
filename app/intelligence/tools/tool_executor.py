from typing import Optional
from app.intelligence.tools import ToolRegistry
from app.intelligence.messages import MessageTool
from app.intelligence.tracing import TraceEventType
from app.intelligence.messages import MessageToolCall
from app.intelligence.security import SecurityMonitor
from app.intelligence.middleware import MiddlewareBase
from app.intelligence.tracing import TracingServiceNull
from app.intelligence.tracing import TracingServiceBase
from app.intelligence.security import SecurityPromptType
from app.intelligence.middleware import MiddlewareToolResultLimit
from app.intelligence.middleware import MiddlewareToolResultInspection


class ToolExecutor:
    """Bridges a MessageToolCall produced by the model with the concrete ToolBase
    instance that handles it: it resolves the tool by name, validates the arguments
    against the tool's input model, so bad arguments never reach execution, runs it and
    wraps the result in a MessageTool for the next turn. An exception becomes a
    MessageTool with status="error", so the model can decide how to recover.

    Each call runs inside a tool span, timed, with the arguments, the status and the
    result. Every result then passes through result_middlewares, in order, inside that
    span. By default they inspect it for the threat its tool names and cap its length at
    MAX_RESULT_CHARS, so the check runs on the whole result and before any cut."""

    MAX_RESULT_CHARS = 16_000

    def __init__(self, registry: ToolRegistry,
        tracing_service: Optional[TracingServiceBase] = None,
        security_monitor: Optional[SecurityMonitor] = None,
        result_middlewares: Optional[list[MiddlewareBase[MessageTool]]] = None) -> None:
        self._registry = registry
        self._tracing_service: TracingServiceBase = (
            tracing_service
            if tracing_service is not None
            else TracingServiceNull()
        )
        self._security_monitor: SecurityMonitor = (
            security_monitor
            if security_monitor is not None
            else SecurityMonitor(self._tracing_service)
        )
        self._result_middlewares: list[MiddlewareBase[MessageTool]] = (
            result_middlewares
            if result_middlewares is not None
            else [
                MiddlewareToolResultInspection(self._security_monitor, self._threat_of),
                MiddlewareToolResultLimit(self.MAX_RESULT_CHARS)
            ]
        )

    def _threat_of(self, name: str) -> Optional[SecurityPromptType]:
        tool = self._registry.get(name)
        return tool.result_threat if tool is not None else None
    def execute(self, tool_call: MessageToolCall) -> MessageTool:
        with self._tracing_service.span(
            TraceEventType.TOOL_STARTED,
            TraceEventType.TOOL_EXECUTED,
            tool_call.name,
            {"args": tool_call.args, "call_id": tool_call.id}
        ) as span:
            result = self._run(tool_call)
            for current_middleware in self._result_middlewares:
                current_middleware.process(result)
            span["status"] = result.status
            span["result"] = result.text
        return result

    def _run(self, tool_call: MessageToolCall) -> MessageTool:
        tool = self._registry.get(tool_call.name)

        if tool is None:
            return MessageTool(
                tool_call_id = tool_call.id or "",
                name = tool_call.name,
                content = f"Unknown tool '{tool_call.name}'.",
                status = "error"
            )

        try:
            parsed_input = tool.input_schema.model_validate(tool_call.args)
            result = tool.execute(parsed_input)
            return MessageTool(
                tool_call_id = tool_call.id or "",
                name = tool_call.name,
                content = str(result),
                artifact = result,
                status = "success"
            )
        except Exception as e:
            return MessageTool(
                tool_call_id = tool_call.id or "",
                name = tool_call.name,
                content = str(e),
                status = "error"
            )
