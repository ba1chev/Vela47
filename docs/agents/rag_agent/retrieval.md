# Retrieval

Retrieval turns a question into a short list of candidate passages from the user's documents. It is deliberately generous: it casts the net, and reranking decides what is relevant. It runs in two layers of the RAG pipeline, Query and Retrieval, and hands twelve candidates on.

## Query rewriting

A follow-up such as "how often must it be calibrated?" finds nothing on its own, because "it" is in an earlier turn. The Query layer rewrites the latest message into a standalone query, here "how often must the ACME-7 sensor be calibrated?".

Without earlier turns the question is used as written, with no model call. With them, the model receives one message laid out as a transcript:

```text
CONVERSATION:
User: What does the ACME-7 sensor measure?
Assistant: The ACME-7 measures humidity in the server room.

LATEST MESSAGE: How often must it be calibrated?

STANDALONE QUERY:
```

The earlier turns go in as text, each cut to 400 characters, not as chat turns: a small model given real turns tends to answer the question instead of rewriting it. The system prompt asks it to resolve names, codes and references from the earlier turns, keep names, codes and numbers exactly as written, never answer, and return a message that already stands on its own unchanged.

The first line of the reply, stripped of quotes, is the rewrite. A rewrite longer than the question plus 160 characters is treated as an answer and discarded, and an empty one too; the question is then searched as written.

## Two searches

The Retrieval layer searches twice, once for the question as written and once for the rewrite, and fuses the two rankings. A good rewrite makes a follow-up findable, and a bad one cannot lose what the question alone would have found. When the rewrite equals the question, it searches once.

## One search

Each search scores every chunk of the user in two ways and fuses the scores.

**By meaning.** The query is embedded and compared with the stored vector of every chunk by cosine similarity. Queries and passages are embedded differently: on `qwen3-embedding` a query carries the instruction the model was trained with, and a passage does not.

```text
Instruct: Given a question, retrieve passages from the user's documents that answer it
Query: <query>
```

Titan on Bedrock takes the query as it is.

**By words.** BM25 scores every chunk by the query's words, with $k_1 = 1.5$ and $b = 0.75$, over lower-cased Unicode word tokens, so Cyrillic and Latin text are tokenized the same way. It is what lets an exact token, an error code, a function name or a version number, outrank passages that only sound related. A chunk that shares no word with the query is left out of this ranking.

**Fusion.** Cosine similarities and BM25 scores are on scales that cannot be compared, so each is first scaled to $[0, 1]$ between the lowest and the highest score of its own ranking, $\hat{c}$ and $\hat{b}$. A chunk that shares no word with the query has $\hat{b} = 0$. The two are then added, BM25 at half the weight (relative score fusion):

$$
s(d) = \hat{c}(d) + w \, \hat{b}(d), \qquad w = 0.5
$$

A chunk close in meaning and sharing a rare word comes first, and an exact identifier still lifts a passage that meaning alone ranks low. Reciprocal rank fusion, used before, counted only ranks. For a paraphrased question BM25 ranks the chunks that share common words with it, "how", "runs", "plan", and the top of that ranking weighed as much as the top of the cosine ranking, so it pushed passages close in meaning out of the twelve. With scores, a weak keyword match stays weak. On the retrieval eval, the switch raised recall@1 from 0.53 to 0.65 and MRR from 0.66 to 0.75, lost no lexical question, and found one more paraphrase among the twelve (see [Measured](#measured)). Weights from 0.3 to 0.7 scored the same; 0.5 is the middle of that range. The search keeps twice as many chunks as it needs, 24, and then removes near-duplicates: a chunk whose cosine similarity to one already kept is 0.95 or more is dropped.

## Fusing the two searches

The rankings of the question and of the rewrite are fused by reciprocal rank, $\sum 1 / (60 + r)$ over the rank $r$ in each, and the best twelve become the candidates. The two searches score the same chunks against two texts, so their ranks agree in meaning, and a chunk both find comes first.

## The store

`VectorDbMemory` is built for each request from the user's chunks, loaded from the database with their vectors, so nothing is embedded again but the query. The cosine search is brute force over all of them, and the keyword index is built per search. Within the quota of 2 MB of text per user, about 4,000 chunks at most, the cosine ranking takes about 0.2 s per search on a laptop (0.02 s for 500 chunks), and there is no index to keep in step with uploads and deletions. It is not meant for large corpora.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Characters of an earlier turn in the transcript | 400 | `RagQueryLayer.TURN_CHARS` |
| Longest rewrite, beyond the question | 160 characters | `RagQueryLayer.MAX_EXTRA_CHARS` |
| Candidates handed to reranking | 12 | `RagPolicyFull` |
| Oversampling before deduplication | × 2 | `HybridSearchPolicy` |
| Near-duplicate threshold | cosine ≥ 0.95 | `HybridSearchPolicy` |
| Weight of BM25 in a search | 0.5 | `VectorDbOperationHybridSearch` |
| Reciprocal rank constant $k$, across the two searches | 60 | `reciprocal_rank_scores` |
| BM25 $k_1$, $b$ | 1.5, 0.75 | `VectorDbKeywordIndex` |

## In the deep agent

The RESEARCH subagent searches the same documents through the `search_documents` tool, with the same store and the same hybrid search, for up to 4 passages by default and at most 8, each cut to 900 characters. The tool is offered only when the user has documents. It searches once, for the query the subagent writes; there is no rewrite and no reranking.

## Other policies

Search is composed of operations that a policy resolves, so the hybrid search is one choice among several: a semantic-only policy and a search-and-refine policy exist beside it. Graph searches (breadth-first, depth-first, uniform cost, A*, greedy, beam, hill climbing, IDA*) and an HNSW approximate nearest-neighbour index are implemented next to the operations but not used by any policy yet.

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/rag_agent/rag_layers/rag_query/rag_query_layer.py` | `RagQueryLayer`: the rewrite |
| `app/intelligence/agents/rag_agent/prompts/rag_query_system_prompt.py` | its system prompt |
| `app/intelligence/agents/rag_agent/rag_layers/rag_retrieval/rag_retrieval_layer.py` | `RagRetrievalLayer`: the two searches and their fusion |
| `app/intelligence/memory/vector_db_memory/vector_db_memory.py` | `VectorDbMemory`: the store and the query embedding |
| `app/intelligence/memory/vector_db_memory/vector_db_operation/vector_db_operation_policy_hybrid_search.py` | `HybridSearchPolicy` |
| `app/intelligence/memory/vector_db_memory/vector_db_operation/vector_db_operation_hybrid_search.py` | `VectorDbOperationHybridSearch`: cosine and BM25 scores fused |
| `app/intelligence/memory/vector_db_memory/vector_db_operation/vector_db_utils.py` | `relative_score_fusion`, `reciprocal_rank_scores` |
| `app/intelligence/memory/vector_db_memory/vector_db_operation/vector_db_keyword_index.py` | `VectorDbKeywordIndex`: BM25 |
| `app/intelligence/memory/vector_db_memory/vector_db_operation/vector_db_operation_deduplicate.py` | `VectorDbOperationDeduplicate` |
| `app/intelligence/tools/knowledge_tools/tool_search_documents/tool_search_documents.py` | `ToolSearchDocuments`: the deep agent's access |

Tests: `tests/unit/agents/rag_agent/test_rag_layers.py` and, under `tests/unit/memory/`, the tests of the store, the operations and the policies.

## Trace

The Query layer records whether the question was searched as written or rewritten, the rewrite and whether it was accepted. Each search is a step of the Retrieval layer holding the embedded query, the cosine ranking with its similarities, the BM25 ranking with its scores and the query's words, the fused ranking with the BM25 weight and each chunk's rank in both, and the near-duplicates removed with what they duplicated. The candidates, fused across both searches, close the layer.

## Measured

`tests/evals/test_evals_retrieval.py` measures retrieval and reranking on 43 questions over a frozen copy of the project's own documentation (`tests/evals/evals_corpus/`, 17 documents, about 135 KB). Each question names the document that answers it and a phrase copied from it; a chunk is relevant when it holds that phrase. The questions are of three kinds: 17 lexical, sharing an exact number, name or identifier with the answer; 22 paraphrased, sharing almost no word with it; and 4 in Bulgarian over the English documents. The eval runs the agent's own layers, up to reranking, on the environment's backend:

```bash
VELA47_MODEL_CLIENT=bedrock VELA47_AWS_REGION=eu-central-1 .venv/bin/python -m pytest -m evals tests/evals/test_evals_retrieval.py -s
```

On Bedrock (Titan embeddings), on 29 November 2026, with reciprocal rank fusion inside a search (before) and relative score fusion (now):

| | All | Lexical | Paraphrased | Bulgarian |
|---|---|---|---|---|
| Recall@1 | 0.53 → 0.65 | 0.82 → 0.88 | 0.32 → 0.50 | 0.50 → 0.50 |
| Recall@4 | 0.84 → 0.88 | 0.94 → 1.00 | 0.77 → 0.82 | 0.75 → 0.75 |
| Recall@12 (the candidates) | 0.91 → 0.93 | 1.00 → 1.00 | 0.86 → 0.91 | 0.75 → 0.75 |
| MRR | 0.66 → 0.75 | 0.89 → 0.93 | 0.49 → 0.62 | 0.62 → 0.62 |

Every lexical question finds its chunk, almost always first: BM25 matches the exact token. Paraphrases gained the most, since a match on common words no longer outweighs meaning. Three questions are still missed. Two are paraphrases whose answer sits in a list or a bullet among other things (`parallel_steps`, `peers`), and one is a Bulgarian question over English text, which shares no word with it and is ranked 59th by meaning.

Before the change, the same chunks were also measured with each one's section and document title written into the text that is embedded and indexed for BM25 (contextual chunk headers), and with BM25 run over the section and keywords as a field of their own. Neither found a missed chunk, and the second lowered recall@1 to 0.44, so the metadata stays out of the search and is shown to reranking instead.
