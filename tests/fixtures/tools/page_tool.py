from app.intelligence.tools import ToolBase
from tests.fixtures.tools.add_input import AddInput
from app.intelligence.security import SecurityPromptType


class PageTool(ToolBase[AddInput, str]):
    """Returns a fixed page of text and names prompt injection as the threat its results
    may carry, like a tool that reads the web, so a test can send a long or hostile
    result through the executor without a network."""

    def __init__(self, page: str) -> None:
        super().__init__()
        self._page: str = page

    @property
    def name(self) -> str:
        return "read_page"

    @property
    def description(self) -> str:
        return "Returns a page."

    @property
    def input_schema(self) -> type[AddInput]:
        return AddInput

    @property
    def result_threat(self) -> SecurityPromptType:
        return SecurityPromptType.INJECTION

    def execute(self, input: AddInput) -> str:
        return self._page
