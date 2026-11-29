# Generation

Generation writes the answer from the passages reranking kept, cites them by number and streams the text to the browser as it is produced. The numbers it cites are the numbers it was given, and the same numbers travel with the answer, so every `[n]` in a reply can be traced to the passage behind it, also after the conversation is reopened.

It runs as the Generation layer, the last of the pipeline, in one streamed model call.

## The prompt

The model receives a system prompt, then the earlier turns of the conversation as chat turns, then one message with the sources and the question:

```text
SOURCES:
[1] Operations Runbook.md
The ACME-7 sensor is calibrated every 90 days by the facilities team...

[2] Maintenance Schedule.pdf
...

QUESTION: How often must it be calibrated?
```

Sources are numbered from 1 in the order reranking kept them, each under its document's title and given whole. The question comes last, because what a small model reads last weighs most, and it is the question as the user asked it, not the rewrite used for searching; the earlier turns resolve its references.

The earlier turns are the last 6 messages of the conversation, each cut to 1,200 characters by the agent before the pipeline runs.

## With sources

The system prompt tells the model it answers from the user's own documents and asks it to:

- start with the answer itself, without "based on the sources" or a description of them;
- answer from the sources, and when they cover only part of the question, answer that part, say what the documents do not cover, and add what it knows about the rest only if it says that does not come from the documents;
- treat what the user said earlier in the conversation, such as their name, as known without a source;
- put the number of the supporting source after each claim, like `[1]`, and never cite a source for something it does not say;
- copy numbers, names, codes and times exactly as the sources write them;
- keep it short: one or two sentences for a simple question, a short list for several items.

## Without sources

When no passage survives reranking, the agent still answers, like a general assistant. The message is then only the question, after a different system prompt, which says that a search of the user's documents found nothing and asks the model to:

- reply briefly and naturally, from the conversation, to a greeting, thanks, small talk or a question about the conversation;
- answer any other question from its general knowledge, then say in one short sentence that this does not come from the user's documents;
- never cite or invent a source;
- say so when it does not know, rather than guess;
- keep it as short as the request allows.

That answer is streamed the same way and carries an empty list of sources.

## Citations

Citations are plain `[n]` in the text; nothing in the server rewrites or removes them. After the answer is complete, the layer reads every `[n]` in it and records which sources were cited, which were not, and which numbers name no source at all. In the browser each `[n]` that matches a source becomes a button that opens the sources and points at that passage; numbers without a source, and text inside code or links, are left as they are.

## Streaming

Each piece of text the model produces is emitted at once as an answer chunk, and the chat route relays it to the browser as a `chunk` frame of the server-sent event stream. When the run is over the answer is stored with its sources and its trace, and an `answer` frame follows with the whole text, the agent's name and the sources.

## Sources

The answer carries `response_metadata.sources`, one entry per number:

| Field | Value |
|---|---|
| `index` | The number the passage was given and is cited by |
| `document_id` | Id of the document the passage was cut from |
| `title` | The document's title |
| `chunk_index` | Position of the chunk in its document, from 0 |
| `section` | Heading path of the chunk, or empty |
| `score` | The reranker's score from 0 to 10, or empty when reranking fell back |
| `excerpt` | The first 240 characters of the passage |

A passage without metadata still becomes a source, with the fields it lacks left empty. The browser lists the sources under the answer with their titles, scores and excerpts. Because the sources are stored with the message, a reopened conversation shows them again.

## Model settings

Generation uses the same model as the other roles of the environment (`qwen3.5:9b` on Ollama, Claude Sonnet 5.5 through `eu.anthropic.claude-sonnet-5-5` on Bedrock), with temperature 0.4, reasoning off, an 8,192-token context on Ollama and the output capped at 8,192 tokens.

## Security before it

The security layer runs between retrieval and reranking and inspects everything reranking and generation will read: the question for jailbreaking, and the earlier answers and the twelve candidates for poisoning. It works in monitor mode: its findings go to the trace and to `RagContext.security`, and nothing is removed, changed or refused. Generation does not read the findings; a flagged passage that reranking keeps is still a source.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Passages given, at most | 4 | `RagPolicyFull` |
| Earlier messages, at most | 6 | `build_rag_agent` (`max_context_window_size`) |
| Characters of an earlier message | 1,200 | `AgentBase.HISTORY_MESSAGE_CHARS` |
| Excerpt in a source | 240 characters | `RagGenerationLayer.EXCERPT_CHARS` |
| Temperature | 0.4 | `build_rag_agent` |
| Reasoning | off | `ModelConfig.think` default |
| Output cap | 8,192 tokens | `ANSWER_MAX_OUTPUT_TOKENS` |
| Context on Ollama | 8,192 tokens | `CONTEXT_WINDOW_TOKENS` |

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/rag_agent/rag_layers/rag_generation/rag_generation_layer.py` | `RagGenerationLayer`: the prompt, the stream, the sources and the citations |
| `app/intelligence/agents/rag_agent/prompts/rag_generation_system_prompt.py` | the system prompt with sources |
| `app/intelligence/agents/rag_agent/prompts/rag_no_sources_prompt.py` | the system prompt without sources |
| `app/intelligence/agents/rag_agent/rag_context.py` | `RagContext`: the question, history, passages and scores it reads |
| `app/intelligence/agents/rag_agent/rag_layers/rag_security/rag_security_layer.py` | `RagSecurityLayer`: the inspection before reranking |
| `app/server/builders/rag_agent_builder/rag_agent_builder.py` | `build_rag_agent`: the generation model's settings |
| `app/server/routes/chat_routes/chat_stream.py` | relays the chunks and the answer, stores the sources |
| `app/server/static/js/messages.js` | `renderSources`, `linkCitations`: the sources and citations in the browser |

Tests: `tests/unit/agents/rag_agent/test_rag_layers.py` and `test_rag_agent.py`, `tests/unit/server/routes/test_chat_stream.py` and `tests/unit/server/builders/test_rag_agent_builder.py`. `tests/unit/agents/test_prompt_languages.py` keeps the prompts free of any mention of languages.

## Trace

The Generation layer opens with a Sources record: how many sources were numbered, which system prompt was used, and every source with its number, chunk id, title and chunk index. The model call is reported as streamed, with the number of pieces, the time to the first token and the tokens used, and every piece is an answer chunk in the trace. A Citations record closes the layer with the numbers cited, the sources left uncited, numbers that name no source, and the length of the answer.

## Not measured yet

Whether each citation supports the claim it follows is not checked by the code. The live evaluation checks that an answer cites a source, and that it cites none when the documents do not answer the question; faithfulness is scored only by a separate judge model run over finished evaluations.
