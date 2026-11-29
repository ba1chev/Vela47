# Merging

Merging writes the answer the user reads, from everything the run gathered. It is the last layer of the pipeline and one model call, streamed. It reads more than the results: the user's request, the instruction of each step and the conversation, so it can tell whether the reports answer what was asked and write the answer as the next turn of the chat.

## The report

The model receives the run laid out as one message. For the planner prompt's first example, a function and its test, it reads:

```text
The user's request: add a function that converts Celsius to Fahrenheit to units.py and test it

The workers' reports, each under the step it answers:

Step 1 (CODE): Create to_fahrenheit(celsius) in units.py that converts a Celsius temperature to Fahrenheit. Report the file and the function you wrote.
Report (success): Created units.py with to_fahrenheit(celsius).
Checked by the system: Files created: units.py (3 lines).

Step 2 (TEST): Write pytest tests for to_fahrenheit(celsius) from units.py covering normal values and edge cases, and run them. Report how many passed and any failure.
Report (success): tests/test_units.py, 4 passed.
Checked by the system: Files created: tests/test_units.py (14 lines).
Checked by the system: The system ran the tests after this step: All tests passed.

Write your answer to the user's request now.
```

The request is the one the user wrote, not the planner's restatement of it. Results follow in the order of the plan, whichever finished first. Each step's instruction is found through the task its result names by id, and failing that, from the plan step at the same position. A report marked `error` carries the exception that ended the step, passed on as it is: a gap belongs in an honest answer. When the plan had no steps, the line after the request reads "No step was needed for this request." and no step follows.

Two other layouts failed. With the reports listed apart from the steps, a small model paired reports with the wrong steps; under capitalised labels, it copied the labels into the answer. Each report therefore sits in plain sentences under the step it answers.

## System prompt

The system prompt asks the model to:

- answer the request directly, starting with what the user asked, without mentioning the plan, the steps or the workers;
- with no reports, reply from the conversation and its general knowledge, and say so if it does not know;
- with reports, use only what they say, add no facts, dates, numbers or results from memory, and say when reports disagree;
- treat lines starting with "Checked by the system" as coming from the files and tools themselves, and side with them when a report disagrees;
- read a report marked error as a failed step and say in one sentence what is missing instead of guessing it;
- name the sources the reports give (URLs, document titles, file names) next to what they support;
- for code, say which files were created or changed and what the tests showed, and never describe tests no report states;
- keep the answer as short as the request allows, with a list for several items, and write it as the next turn of the conversation.

## Evidence beside the reports

A report is the subagent's own account of its work, and a small model's account drifts: tests reported as passing that never ran, files reported as written that were not. The [probes](probes.md) check the same step for themselves and their findings travel with the result as evidence, one sentence each. Merging writes them under the report they belong to, so the model sees claim and check side by side, and marks them so the prompt can rank them above the report. A step that messaged another worker adds one more line, saying how many messages the system carried (see [a2a](a2a.md)). A failed step has no evidence.

## History and streaming

The messages are the system prompt, the earlier turns and the report, in that order. The earlier turns are the same bounded history planning reads: the last 8 messages, each cut to 1,200 characters.

The reply is streamed. Each piece of text is reported to the run's tracer as an `answer_chunk` event as soon as it arrives, and the chat stream sends it to the browser as an SSE `chunk` frame, so the answer appears while it is being written. The pieces joined are the final answer, which `DeepAgent` adds to its memory and returns. If the pipeline ends without an answer, `DeepAgent` returns an empty one, so the turn is still recorded.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Temperature | 0.6, reasoning off | `build_deep_agent` |
| Output cap | 8,192 tokens | `ANSWER_MAX_OUTPUT_TOKENS` |
| Context per model call | 8,192 tokens | `CONTEXT_WINDOW_TOKENS` |
| Earlier messages | 8, each up to 1,200 characters | `build_deep_agent`, `AgentBase.HISTORY_MESSAGE_CHARS` |
| Model | `qwen3.5:9b` on Ollama, `eu.anthropic.claude-sonnet-5-5` on Bedrock | `MODEL_NAMES` |

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/deep_agent/operation_layers/operation_merging/operation_merging_layer.py` | `OperationMergingLayer`: the report and the streamed call |
| `app/intelligence/agents/deep_agent/prompts/merging_system_prompt.py` | its system prompt |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_result.py` | `OperationSubagentResult`: report, status and evidence |
| `app/intelligence/agents/deep_agent/deep_agent.py` | `DeepAgent`: records and returns the answer |
| `app/server/routes/trace_stream/trace_stream.py` | turns answer chunks into SSE `chunk` frames |

Tests: `tests/unit/agents/deep_agent/test_operation_merging_layer.py` and `test_deep_agent.py`.

## Trace

The Merging layer is a span that closes with whether the run has an answer. It holds the streamed model call: the whole prompt with the report as the model received it, the number of chunks, the time to the first token, the full reply and the tokens. The `answer_chunk` events are streamed live but left out of the trace stored with the answer, since the model call already holds the whole text.

## Not checked

Nothing compares the answer with the evidence after it is written. The prompt asks the model to side with the evidence; the live evaluation measures how often it does not, as `false_test_claim`: an answer that says the tests passed when a re-run of them says otherwise.
