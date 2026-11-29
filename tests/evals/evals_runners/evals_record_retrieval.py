from pydantic import Field
from typing import Optional

from tests.evals.evals_runners.evals_record_base import EvalsRecordBase


class EvalsRecordRetrieval(EvalsRecordBase):
    """One question put through query rewriting, retrieval, the security layer and
    reranking, and checked against the chunks that hold its gold phrase: where the first
    of them ranked among the candidates, and whether reranking kept it. Generation is
    not run; what it is given is all that is measured."""

    kind: str = Field(
        description = "The case's kind: lexical, paraphrase or bulgarian."
    )
    relevant: int = Field(
        ge = 0,
        description = "How many indexed chunks hold a gold phrase. 0 means the phrase was cut across "
            "two chunks, and the case measures nothing."
    )
    rank: Optional[int] = Field(
        default = None,
        description = "Position, from 1, of the first relevant chunk among the candidates. None when "
            "none of them is relevant."
    )
    reciprocal_rank: float = Field(
        ge = 0,
        description = "1 / rank, or 0 when no candidate is relevant; its mean over the cases is the MRR."
    )
    hit_at_1: bool = Field(description = "Whether the first candidate is relevant.")
    hit_at_4: bool = Field(description = "Whether a relevant chunk is among the first 4 candidates.")
    hit_at_12: bool = Field(description = "Whether a relevant chunk is among the candidates, at most 12.")
    kept: int = Field(
        ge = 0,
        description = "How many passages reranking kept for generation."
    )
    kept_relevant: bool = Field(
        description = "Whether a relevant chunk is among the kept passages."
    )
    precision_kept: Optional[float] = Field(
        default = None,
        description = "Share of the kept passages that are relevant. None when nothing was kept."
    )
    dropped_by_reranking: bool = Field(
        description = "Whether a relevant chunk was among the candidates but reranking did not keep it."
    )
    reranked: bool = Field(
        description = "Whether reranking scored the candidates, rather than keeping retrieval order "
            "because its reply could not be read."
    )
    candidates: list[str] = Field(
        default_factory = list,
        description = "Ids of the candidates in order, as <document>-<chunk>."
    )
    passages: list[str] = Field(
        default_factory = list,
        description = "Ids of the kept passages in order."
    )
