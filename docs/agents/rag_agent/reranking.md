# Reranking

Retrieval hands on twelve candidates and is generous on purpose: hybrid search ranks by similarity and shared words, and a passage that sounds related ranks as well as one that answers. Reranking reads each candidate against the question and keeps those that answer it, best first, at most four. What it keeps is all that generation sees and cites, and when it keeps nothing the agent answers without the documents.

It runs as the Reranking layer, after the security layer, in one structured model call that scores every candidate at once.

## What the model sees

The system prompt asks the model to score every numbered passage from 0 to 10 by how well it answers the query, to read the line above each passage as the document and section it comes from, to judge only what the passage itself says, and to judge its meaning rather than whether it repeats the query's words. It closes with the reply's shape and an example. The passages follow in one message:

```text
QUERY: How often must it be calibrated?
SAME QUERY, WITH ITS REFERENCES RESOLVED: How often must the ACME-7 sensor be calibrated?

PASSAGES:
[1] sensors.md › Sensors › ACME-7 › Calibration
The ACME-7 sensor is calibrated every 90 days by the facilities team...

[2] ...
```

Passages are judged against the question as asked. The rewrite from the Query layer is shown on a second line only when there is one and it differs from the question, to resolve what "it" refers to. Each passage is shown under its number, its document's title and the path of the headings it sits under, read from the chunk's metadata, then whole, up to 1,000 characters, above the 800 a chunk holds at most.

Both were measured on the retrieval eval. Passages used to be cut to their first 500 characters with no title: the two relevant chunks reranking dropped both held their answer after character 500, a `## Hotfix` section that begins near the end of a chunk about teardown, so the model never saw it. Shown whole and under their section, reranking dropped none of the 43, and a relevant chunk was kept in 0.93 of the questions instead of 0.88.

## The scores

The reply is held to a JSON schema generated from `RagRelevance`, the same model that parses it, so what is asked for and what is parsed cannot drift apart:

```json
[{"index": 1, "score": 9}, {"index": 2, "score": 0}]
```

Each entry names a passage by the number it was shown under, from 1, because a small model reliably repeats a number and not a long chunk id. The score is an integer from 0 to 10: 10 answers the query directly, 5 is on the subject without answering it, 0 is unrelated.

The reply is a bare list rather than an object holding one. Wrapped in an object, `qwen3:1.7b` scored every passage correctly and still failed validation by leaving the wrapper out, so the contract follows the shape the model writes. The schema's `minItems` and `maxItems` are both set to the number of candidates: without the count, a model held to the schema answered with an empty list.

On Ollama the schema is passed as the output format and constrains decoding. On Bedrock it becomes a JSON schema output format; a model that rejects it is asked again without it, the client remembers that for the model, and the prompt's example still shows the shape. A reply wrapped whole in a Markdown code block is unwrapped before it is parsed.

## Keeping the best

Scores are matched to candidates by number, and a number outside the list is ignored. A candidate the reply leaves unscored counts as 0. The candidates are then sorted by score, highest first, and the sort is stable, so ties keep their retrieval order. Candidates scoring below 4 are dropped, and the first 4 of the rest become the passages. Ordering and the cut are vector store operations, `VectorDbOperationRerank` and `VectorDbOperationFilter`, applied by a `VectorDbOperationManager`.

When no candidate reaches 4, there are no passages, and generation answers with its no-sources prompt. With no candidates at all the layer makes no model call.

## When the reply cannot be read

A reply that fails validation, whether malformed JSON, the wrong shape or one cut off at the output cap, does not fail the run. The first 4 candidates are kept in retrieval order and no scores are recorded. Generation then answers from those passages, and their sources carry no score.

## Model settings

The reranker uses the same model as the other roles of the environment (`qwen3.5:9b` on Ollama, Claude Sonnet 5.5 through `eu.anthropic.claude-sonnet-5-5` on Bedrock), with its own `ModelConfig`: temperature 0.1, reasoning off (`think` is left at its default, `False`), output capped at 512 tokens, and an 8,192-token context on Ollama. Bedrock takes no context setting, and Claude Sonnet 5.5 takes no temperature; the client drops it after the first refusal.

## Scores in the answer

The scores are kept in `RagContext.relevance`, keyed by chunk id. Generation copies each passage's score into its entry in the answer's sources, and the browser shows it beside the passage as "relevance n/10". After the fallback the score is empty and nothing is shown.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Candidates judged | 12 | `RagPolicyFull` |
| Passages kept, at most | 4 | `RagPolicyFull`, `RagRerankingLayer` |
| Lowest score kept | 4 | `RagPolicyFull`, `RagRerankingLayer` |
| Characters of a passage shown, at most | 1,000 | `RagRerankingLayer.PASSAGE_CHARS` |
| Score range | 0 to 10 | `RagRelevanceScore` |
| Temperature | 0.1 | `build_rag_agent` |
| Reasoning | off | `ModelConfig.think` default |
| Output cap | 512 tokens | `RERANKING_MAX_OUTPUT_TOKENS` |
| Context on Ollama | 8,192 tokens | `CONTEXT_WINDOW_TOKENS` |

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/rag_agent/rag_layers/rag_reranking/rag_reranking_layer.py` | `RagRerankingLayer`: the report, the call, the cut and the fallback |
| `app/intelligence/agents/rag_agent/rag_layers/rag_reranking/rag_relevance.py` | `RagRelevance`: the reply as a list, and its schema |
| `app/intelligence/agents/rag_agent/rag_layers/rag_reranking/rag_relevance_score.py` | `RagRelevanceScore`: one passage's number and score |
| `app/intelligence/agents/rag_agent/prompts/rag_reranking_system_prompt.py` | its system prompt |
| `app/intelligence/memory/vector_db_memory/vector_db_operation/vector_db_operation_rerank.py` | `VectorDbOperationRerank`: stable sort by score |
| `app/intelligence/memory/vector_db_memory/vector_db_operation/vector_db_operation_filter.py` | `VectorDbOperationFilter`: the threshold |
| `app/intelligence/agents/rag_agent/rag_policies/rag_policy_full.py` | `RagPolicyFull`: candidates, top-n and threshold |
| `app/server/builders/rag_agent_builder/rag_agent_builder.py` | `build_rag_agent`: the reranker's model settings |

Tests: `tests/unit/agents/rag_agent/test_rag_layers.py` and `tests/unit/server/builders/test_rag_agent_builder.py`.

## Trace

The model call is reported inside the Reranking layer with its configuration, the prompt, the schema's name, the reply, the tokens used and the time taken. The Scores record that follows holds how many candidates were kept, the range of the scores, the threshold and the top-n, and every candidate in retrieval order with its rank, its score and whether it was kept, beyond the top four or below the threshold. A reply that could not be read is an Unreadable scores record instead, marked as an error, with the validation error and the raw reply. The layer itself reports how many passages were kept, and "not reranked" when no scores were recorded.

## Measured

The retrieval eval (see [retrieval](retrieval.md#measured)) also records what reranking keeps. On Bedrock, on 29 November 2026, over 43 questions, with passages cut to 500 characters and untitled (before) and whole under their document and section (now), both after the switch to relative score fusion:

| | All | Lexical | Paraphrased | Bulgarian |
|---|---|---|---|---|
| A relevant chunk among the kept passages | 0.88 → 0.93 | 1.00 → 1.00 | 0.86 → 0.91 | 0.50 → 0.75 |
| Share of the kept passages that are relevant | 0.35 → 0.35 | 0.41 → 0.36 | 0.33 → 0.35 | 0.25 → 0.31 |
| A relevant candidate not kept | 0.05 → 0.00 | 0.00 → 0.00 | 0.05 → 0.00 | 0.25 → 0.00 |

Reranking now keeps every relevant chunk retrieval finds; what it misses, retrieval missed first. It keeps up to 4 passages and a question has 1 or 2 relevant chunks, so the precision is low by construction and a lower bound: a passage counts as relevant only when it holds the case's phrase, and a neighbouring passage may answer as well.
