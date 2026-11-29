from typing import Literal
from pydantic import Field

from tests.evals.evals_cases.evals_case_base import EvalsCaseBase


class EvalsCaseRetrieval(EvalsCaseBase):
    """A question retrieval and reranking are measured on, over EVALS_DOCUMENTS_RETRIEVAL.
    The answer is pinned by gold: phrases copied verbatim from the document that holds
    it, so a chunk is relevant when it contains one of them, whatever the chunker made
    of the text. kind says what the question tests, so results can be read per kind."""

    question: str = Field(
        description = "The question, exactly as a user would ask it, with no earlier turn."
    )
    document: str = Field(
        description = "File name of the corpus document that answers the question."
    )
    gold: tuple[str, ...] = Field(
        min_length = 1,
        description = "Phrases from that document, matched case-insensitively after collapsing "
            "whitespace; a chunk holding any of them is relevant."
    )
    kind: Literal["lexical", "paraphrase", "bulgarian"] = Field(
        description = "lexical: the question shares an exact token with the answer, a number, a "
            "name or an identifier. paraphrase: it shares almost no word with it. bulgarian: it "
            "is asked in Bulgarian over the English documents."
    )
