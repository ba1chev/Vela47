import re
import time
from typing import Optional

from app.server.config import Config
from app.intelligence.agents import RagContext
from app.server.builders import build_rag_agent
from app.intelligence.agents import RagLayerType
from app.server.builders import build_rag_indexer
from app.intelligence.model import ModelClientType
from app.intelligence.model import ModelClientBase
from app.server.builders import build_model_client
from app.intelligence.messages import MessageHuman
from app.intelligence.tracing import TracingService
from app.intelligence.memory import VectorDbMemoryEntry
from tests.evals.evals_runners.evals_runner_base import EvalsRunnerBase
from tests.evals.evals_runners.evals_runners_type import EvalsRunnersType
from tests.evals.evals_cases.evals_case_retrieval import EvalsCaseRetrieval
from tests.evals.evals_runners.evals_record_retrieval import EvalsRecordRetrieval
from tests.evals.evals_cases.evals_cases_retrieval import EVALS_DOCUMENTS_RETRIEVAL


class EvalsRunnerRetrieval(EvalsRunnerBase[EvalsCaseRetrieval, EvalsRecordRetrieval]):
    """Measures the RAG agent's retrieval and reranking over EVALS_DOCUMENTS_RETRIEVAL,
    the project's own documentation, frozen in tests/evals/evals_corpus so results stay
    comparable across commits. The backend is the server's: Bedrock with
    VELA47_MODEL_CLIENT=bedrock, Ollama otherwise. start() indexes the corpus once with
    the upload indexer and finds, for every case, the chunks that hold its gold phrase.

    Each run builds the real agent through build_rag_agent and runs its own layers up to
    reranking, so the configuration measured is the one the server uses; generation is
    left out because nothing here reads the answer."""

    def __init__(self) -> None:
        super().__init__()
        self._client: Optional[ModelClientBase] = None
        self._entries: list[VectorDbMemoryEntry] = []

    @property
    def runner_type(self) -> EvalsRunnersType:
        return EvalsRunnersType.RETRIEVAL

    def _normal(self, text: str) -> str:
        return re.sub(r"\s+", " ", text).lower()

    def start(self) -> None:
        self._client = build_model_client(Config.from_environment())
        if self._client.client_type is ModelClientType.OLLAMA:
            self._require_ollama()
        indexer = build_rag_indexer(self._client)
        self._entries = []
        for current_title, current_text in EVALS_DOCUMENTS_RETRIEVAL.items():
            self._entries.extend(indexer.index(current_title.removesuffix(".md"), current_title, current_text))

    def relevant_ids(self, case: EvalsCaseRetrieval) -> set[str]:
        gold = [self._normal(current) for current in case.gold]
        return {
            current.message.id for current in self._entries
            if current.message.name == case.document and any(phrase in self._normal(current.message.text) for phrase in gold)
        }

    def run(self, case: EvalsCaseRetrieval, run: int) -> EvalsRecordRetrieval:
        relevant = self.relevant_ids(case)
        agent = build_rag_agent(TracingService(), self._entries, self._client)
        context = RagContext(goal = MessageHuman(content = case.question))
        started = time.monotonic()
        crashed = None
        try:
            for current_layer in agent._rag_pipeline._rag_layers:
                if current_layer.layer_type is RagLayerType.GENERATION:
                    break
                current_layer.execute(context)
        except Exception as error:
            crashed = f"{type(error).__name__}: {str(error)[:300]}"

        candidates = [current.message.id for current in context.candidates]
        passages = [current.message.id for current in context.passages]
        rank = next((position for position, current in enumerate(candidates, start = 1) if current in relevant), None)
        kept_relevant = sum(current in relevant for current in passages)
        return EvalsRecordRetrieval(
            case = case.id,
            run = run,
            elapsed = round(time.monotonic() - started, 1),
            crashed = crashed,
            kind = case.kind,
            relevant = len(relevant),
            rank = rank,
            reciprocal_rank = 1 / rank if rank else 0.0,
            hit_at_1 = rank is not None and rank <= 1,
            hit_at_4 = rank is not None and rank <= 4,
            hit_at_12 = rank is not None,
            kept = len(passages),
            kept_relevant = kept_relevant > 0,
            precision_kept = kept_relevant / len(passages) if passages else None,
            dropped_by_reranking = rank is not None and kept_relevant == 0,
            reranked = bool(context.relevance),
            candidates = candidates,
            passages = passages
        )
