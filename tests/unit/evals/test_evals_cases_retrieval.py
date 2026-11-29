import re

from tests.evals.evals_cases.evals_cases_retrieval import EVALS_CASES_RETRIEVAL
from tests.evals.evals_cases.evals_cases_retrieval import EVALS_DOCUMENTS_RETRIEVAL


def normal(text):
    return re.sub(r"\s+", " ", text).lower()


class TestEvalsCasesRetrieval:
    def test_every_case_names_a_document_of_the_corpus(self):
        assert {current.document for current in EVALS_CASES_RETRIEVAL} <= set(EVALS_DOCUMENTS_RETRIEVAL)

    def test_every_gold_phrase_is_in_the_document_it_names(self):
        missing = [
            (current.id, phrase) for current in EVALS_CASES_RETRIEVAL for phrase in current.gold
            if normal(phrase) not in normal(EVALS_DOCUMENTS_RETRIEVAL[current.document])
        ]
        assert missing == []

    def test_case_ids_are_unique(self):
        ids = [current.id for current in EVALS_CASES_RETRIEVAL]
        assert len(ids) == len(set(ids))

    def test_every_kind_has_cases(self):
        assert {current.kind for current in EVALS_CASES_RETRIEVAL} == {"lexical", "paraphrase", "bulgarian"}
