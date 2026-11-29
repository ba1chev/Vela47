import pathlib

from tests.evals.evals_cases.evals_case_retrieval import EvalsCaseRetrieval

EVALS_CORPUS_DIRECTORY = pathlib.Path(__file__).resolve().parent.parent / "evals_corpus"

EVALS_DOCUMENTS_RETRIEVAL: dict[str, str] = {
    current.name: current.read_text(encoding = "utf-8") for current in sorted(EVALS_CORPUS_DIRECTORY.glob("*.md"))
}


def case(id: str, kind: str, document: str, question: str, *gold: str) -> EvalsCaseRetrieval:
    return EvalsCaseRetrieval(id = id, kind = kind, document = document, question = question, gold = gold)


EVALS_CASES_RETRIEVAL: list[EvalsCaseRetrieval] = [
    case("chunk_max_length", "lexical", "chunking.md", "How many characters can a chunk hold at most?", "never longer than 800"),
    case("chunk_search", "paraphrase", "chunking.md", "How are all the splitting points of a file decided at once instead of one by one?", "cheapest segmentation of the whole document"),
    case("chunk_fee", "paraphrase", "chunking.md", "Why is there a fixed price on every split, so the text is not split everywhere?", "a cut has to save more than it costs"),
    case("chunk_measured", "lexical", "chunking.md", "What share of chunks start at a section boundary with the semantic chunker?", "79–81%"),
    case("rrf_constant", "lexical", "retrieval.md", "What value of k does reciprocal rank fusion use?", "k = 60"),
    case("two_searches", "paraphrase", "retrieval.md", "Why look things up with the original wording as well as the reworded one?", "a bad one cannot lose what the question alone would have found"),
    case("near_duplicates", "lexical", "retrieval.md", "Which cosine similarity makes a chunk a near-duplicate that is removed?", "0.95 or more is dropped"),
    case("transcript", "paraphrase", "retrieval.md", "Why are previous turns handed over as plain text rather than as chat turns when the follow-up is reworded?", "tends to answer the question instead of rewriting it"),
    case("rerank_fallback", "paraphrase", "reranking.md", "What happens when the relevance judgement comes back as broken JSON?", "The first 4 candidates are kept in retrieval order"),
    case("rerank_threshold", "lexical", "reranking.md", "Below which score are candidates dropped by the reranker?", "Candidates scoring below 4 are dropped"),
    case("citation_format", "lexical", "generation.md", "In what format are citations like [n] written in the answer?", "Citations are plain `[n]` in the text"),
    case("no_sources", "paraphrase", "generation.md", "What does the assistant do when nothing in my files is relevant to what I asked?", "the agent still answers, like a general assistant"),
    case("citations_checked", "paraphrase", "generation.md", "After the reply is written, how does the system find out which numbered references it used?", "reads every `[n]` in it and records which"),
    case("upload_limit", "lexical", "loading.md", "What is the size limit of a raw file before extraction, 8 MB?", "8 MB"),
    case("format_order", "paraphrase", "loading.md", "When a file arrives, is the type taken from the declared content type or from the file name ending?", "asks the media type first"),
    case("scanned_pdf", "paraphrase", "loading.md", "What happens if I upload a PDF that is only scanned images?", "typically a scan, is refused"),
    case("topic_count", "lexical", "metadata.md", "How many general topics does the topic register hold?", "100 general topics"),
    case("keyword_passes", "paraphrase", "metadata.md", "How are the most telling words of a passage picked?", "Keywords are chosen in two passes"),
    case("metadata_use", "paraphrase", "metadata.md", "Which of the stored chunk descriptions are actually used when answering?", "Only part of it reaches a run"),
    case("planner_history", "lexical", "planning.md", "How many earlier messages, of up to 1,200 characters, does the deep agent pass on?", "the last 8 messages"),
    case("research_no_reports", "paraphrase", "planning.md", "Why can a web researching worker not be given what earlier workers reported?", "make that address one it may fetch"),
    case("parallel_steps", "paraphrase", "planning.md", "Can independent parts of a plan be worked on simultaneously?", "run at the same time"),
    case("turn_limit", "lexical", "subagents.md", "What is the maximum number of turns in a subagent's loop?", "The loop runs at most 6 turns"),
    case("old_tool_output", "paraphrase", "subagents.md", "What happens to bulky output from earlier tool calls when the worker's memory grows too big?", "replaced, oldest first, by a one-line note"),
    case("test_tools", "lexical", "subagents.md", "Which tools does the TEST subagent get, write_test and what else?", "`write_test`, `run_tests`"),
    case("tests_rerun", "paraphrase", "probes.md", "How does the system make sure the tests a worker claims pass really pass?", "runs the workspace's tests once more after the step"),
    case("report_drift", "paraphrase", "merging.md", "Why are the system's own findings put next to what each worker reported?", "a small model's account drifts"),
    case("lambda_slots", "lexical", "sandbox.md", "How many slots does SandboxPoolLambda keep?", "keeps 10 slots over one function"),
    case("no_bind_mount", "paraphrase", "sandbox.md", "Why are the workspace files copied into the container each time instead of shared with it?", "There is no bind mount because the containers are shared"),
    case("runs_commands", "lexical", "sandbox.md", "Which tool is the only one that calls run() in the sandbox?", "Only `run_tests`, a TEST tool, calls `run()`"),
    case("peers", "paraphrase", "a2a.md", "Which workers are allowed to ask the code author for a fix?", "TEST messages CODE"),
    case("a2a_port", "lexical", "a2a.md", "Which port does the Docker transport for agent-to-agent messages use?", "4747"),
    case("message_cap", "lexical", "a2a.md", "What is max_messages per step for agent-to-agent messages?", "`max_messages`: 2 per step"),
    case("hotfix", "paraphrase", "release_process.md", "How do I ship an urgent correction to what runs in production?", "Branch `hotfix/<name>` from `main`, raise the patch version, merge"),
    case("undo_deployment", "paraphrase", "release_process.md", "How can I go back after a rollout has already completed?", "redeploy the previous release"),
    case("expand_contract", "paraphrase", "change_management.md", "How is a rename shipped without breaking the version that still runs?", "Expand, then contract."),
    case("teardown_order", "lexical", "deployment_order.md", "In which order are the app, database and vpc root modules destroyed?", "`app`, then `database`, then `vpc/eu-central-1`"),
    case("no_aws_keys", "paraphrase", "open_id_connect.md", "How do the CI workflows authenticate to the cloud without long-lived secrets?", "The workflows hold no AWS keys"),
    case("image_pins", "lexical", "dependency_management.md", "How are base images pinned in the Dockerfiles, by tag and sha256?", "tag and `@sha256` digest"),
    case("bg_turn_limit", "bulgarian", "subagents.md", "Колко хода може да направи най-много един subagent?", "The loop runs at most 6 turns"),
    case("bg_no_sources", "bulgarian", "generation.md", "Какво прави агентът, когато в документите няма подходящ пасаж?", "the agent still answers, like a general assistant"),
    case("bg_hotfix", "bulgarian", "release_process.md", "Как се пуска спешна поправка в продукция?", "Branch `hotfix/<name>` from `main`, raise the patch version, merge"),
    case("bg_topics", "bulgarian", "metadata.md", "Колко общи теми има в регистъра на темите?", "100 general topics"),
]
