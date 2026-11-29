import statistics

import pytest

from tests.evals.evals_report import EvalsReport
from tests.evals.evals_runners.evals_runners_type import EvalsRunnersType
from tests.evals.evals_cases.evals_cases_retrieval import EVALS_CASES_RETRIEVAL
from tests.evals.evals_runners.evals_runners_factory.evals_runners_factory import EvalsRunnersFactory

pytestmark = pytest.mark.evals

RUNNER = EvalsRunnersFactory().create(EvalsRunnersType.RETRIEVAL)
RUNS = 1
SUMMARY_FIELDS = ["relevant", "rank", "hit_at_1", "hit_at_4", "hit_at_12", "kept_relevant", "precision_kept", "dropped_by_reranking", "reranked", "elapsed"]
METRICS = {
    "recall@1": lambda records: statistics.mean(current.hit_at_1 for current in records),
    "recall@4": lambda records: statistics.mean(current.hit_at_4 for current in records),
    "recall@12": lambda records: statistics.mean(current.hit_at_12 for current in records),
    "MRR": lambda records: statistics.mean(current.reciprocal_rank for current in records),
    "kept relevant": lambda records: statistics.mean(current.kept_relevant for current in records),
    "precision of kept": lambda records: statistics.mean(current.precision_kept or 0.0 for current in records),
    "dropped by reranking": lambda records: statistics.mean(current.dropped_by_reranking for current in records)
}


def summarize(records):
    groups = {"all": records}
    for current in records:
        groups.setdefault(current.kind, []).append(current)
    lines = [f"{'':20s}" + "".join(f"{name:>14s}" for name in groups)]
    for metric, measure in METRICS.items():
        lines.append(f"{metric:20s}" + "".join(f"{measure(group):14.2f}" for group in groups.values()))
    lines.append(f"{'cases':20s}" + "".join(f"{len(group):14d}" for group in groups.values()))
    return "\n".join(lines)


class TestEvalsRetrieval:
    """Puts every retrieval case through the RAG agent's query, retrieval, security and
    reranking layers over the frozen documentation corpus, once each: retrieval is
    deterministic, and only reranking samples. Prints and writes recall@1, @4 and @12,
    MRR, how often reranking kept a relevant chunk, the precision of what it kept and how
    often it dropped one retrieval had found, overall and per kind of question.

    It asserts only that nothing crashed and that every case measures something; the
    numbers are read, compared before and after a change, and not yet held to a bar."""

    def test_retrieval_and_reranking_over_the_documentation(self):
        records = []
        for current_case in EVALS_CASES_RETRIEVAL:
            case_records = RUNNER.run_all(current_case, RUNS)
            EvalsReport.shared().add(RUNNER.runner_type, current_case.id, case_records, SUMMARY_FIELDS)
            records.extend(case_records)

        summary = summarize(records)
        print(f"\n{summary}")
        report = EvalsReport.shared().directory / "retrieval_metrics.txt"
        report.write_text(summary + "\n", encoding = "utf-8")

        assert [current.case for current in records if current.crashed] == []
        assert [current.case for current in records if current.relevant == 0] == []
