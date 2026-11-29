from app.intelligence.memory import describe_entry
from app.intelligence.memory import VectorDbOperation
from app.intelligence.memory import VectorDbMemoryEntry
from app.intelligence.memory import VectorDbOperationType
from app.intelligence.memory import relative_score_fusion
from app.intelligence.memory import VectorDbOperationSearch
from app.intelligence.tracing import current_tracing_service
from app.intelligence.memory import VectorDbOperationKeywordSearch


class VectorDbOperationHybridSearch(VectorDbOperation):
    """Ranks entries by meaning and by words at once, and keeps the top_k of both. It is
    built from the two single searches rather than beside them: VectorDbOperationSearch
    scores every entry by cosine similarity to the query vector, VectorDbOperationKeyword
    Search scores the ones sharing a word with the query by BM25, and the two are fused
    by relative score.

    Each list's scores are scaled to [0, 1] between its lowest and highest, and an entry
    scores its dense value plus keyword_weight times its BM25 value. Unlike rank fusion,
    a weak BM25 match, one that shares only common words with the query, stays weak, so
    it cannot push a passage close in meaning out of the results:
    VectorDbOperationHybridSearch(query="...", query_vector=vec, top_k=12)."""

    def __init__(self, query: str, query_vector: list[float], top_k: int,
        keyword_weight: float = 0.5) -> None:
        self._query = query
        self._query_vector = query_vector
        self._top_k = top_k
        self._keyword_weight = keyword_weight

    @property
    def operation_type(self) -> VectorDbOperationType:
        return VectorDbOperationType.HYBRID_SEARCH

    def apply(self, entries: list[VectorDbMemoryEntry]) -> list[VectorDbMemoryEntry]:
        dense = VectorDbOperationSearch(query_vector = self._query_vector, top_k = len(entries)).scored(entries)
        lexical = VectorDbOperationKeywordSearch(query = self._query, top_k = len(entries)).scored(entries)
        fused = relative_score_fusion([dense, lexical], [1.0, self._keyword_weight])[:self._top_k]
        dense_ranks = {id(current): rank for rank, (current, _) in enumerate(dense, start = 1)}
        lexical_ranks = {id(current): rank for rank, (current, _) in enumerate(lexical, start = 1)}
        current_tracing_service().record("Fusion", "retrieval", {
            "detail": f"top {len(fused)} by relative score fusion (keyword weight {self._keyword_weight})",
            "keyword_weight": self._keyword_weight,
            "top_k": self._top_k,
            "ranking": [
                describe_entry(current, score, dense_rank = dense_ranks.get(id(current)), keyword_rank = lexical_ranks.get(id(current)))
                for current, score in fused
            ]
        })
        return [current for current, _ in fused]
