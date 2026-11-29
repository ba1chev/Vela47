# Subagents

The subagents do the work of a plan: one fresh subagent per task, each a small ReAct loop over three or four tools. A subagent sees its instruction, the user's request and the reports of the tasks it depends on, never the plan, the other tasks or the conversation, so each step is a narrow job a small model can finish. Tasks run as a graph (see [planning](planning.md#dependencies)): up to three at once, each as soon as the tasks it depends on have finished, and all share the run's workspace, so files a CODE step writes are there for the TEST step after it.

For each task the layer leases a slot from the sandbox pool, builds the subagent through the factory, runs it on a worker thread, and releases the slot in a `finally` block. A subagent that raises becomes an error result with the exception's text, and so does a task that finds no free slot. A task whose dependency failed is not run: its result says which step it was waiting for. Tasks that do not depend on the failure go on, and the results are handed to merging in the order of the plan.

The reports a task depends on are placed above its instruction, each with the step's number, type and instruction, its status, its report cut to 2,000 characters and the facts its probes checked. Each report is inspected for poisoning first, in monitor mode like every other check. RESEARCH never receives them, even when told it depends on a step. The sandbox is described in [sandbox](sandbox.md).

## Types and toolsets

| Type | Tools | Probes |
|---|---|---|
| RESEARCH | `search_documents` (only when the user has documents), `search_files`, `web_search`, `fetch_url` | sources |
| CODE | `list_files`, `read_file`, `write_file`, `edit_file` | workspace |
| TEST | `list_files`, `read_file`, `write_test`, `run_tests` | workspace, tests |
| REVIEW | `list_files`, `read_file`, `search_files` | none |

TEST and REVIEW also get `message_worker` when a CODE subagent ran earlier in the run and is still kept; see [a2a](a2a.md).

The file tools act on the task's sandbox and cap what they return (`read_file` 250 lines at a time, `search_files` 40 matches, `list_files` 200 entries), so one call cannot push the task out of the window. `edit_file` replaces text that must occur exactly once, and `run_tests` runs `python -m pytest -q` in the sandbox. `web_search` returns 6 results by default with their snippets and says the snippets are not sources. `fetch_url` reads 4,000 characters at a time by default and opens only an address that appeared in the task or in a `web_search` result, exactly as it appeared; it learns those addresses through `observe()`, which shows every tool the task message and each tool result. `search_documents` runs the RAG agent's hybrid search for 4 passages of up to 900 characters.

## Blueprints and the factory

An `OperationSubagentBlueprint` is the recipe for one type: tool factories, probe factories, a prompt template, the model, the window size, the window middleware and the iteration cap. `build_deep_agent` makes one per type. Tools and probes are factories because they act on the sandbox of one task, which exists only once the task is dispatched.

All four blueprints use the same model as planning and merging (`qwen3.5:9b` on Ollama, `eu.anthropic.claude-sonnet-5-5` on Bedrock), at temperature 0.3 with reasoning off and 8,192 tokens of context.

`OperationSubagentFactory` builds a new subagent, new tools and a new prompt on every call, so each task starts from an empty memory and its tools act on the sandbox it was leased. A type with no blueprint raises, and the task becomes an error result rather than running on another type.

## System prompt and task message

Each type has a short role prompt: RESEARCH searches with a few keywords, reads the one or two best results with `fetch_url` and reports each fact with its URL or document title; CODE lists and reads before it writes, writes new files whole and edits existing ones; TEST reads the code, writes pytest tests with concrete inputs and runs them; REVIEW reads every file the task is about and reports problems as `file:line`. A shared part follows, with the tool names filled in: start with a tool call, read each result before the next call, stop after usually two to five calls, report only what the tools showed, and make the last message a short, complete report, since nothing else is passed on.

The task arrives as one human message:

```text
Your task: <instruction>

For context, the user's request was: "<request>".
```

A closing sentence tells the worker to do only its task, since other workers handle the rest of the request. A task without a request is handed over as the instruction alone.

## The loop

The loop runs at most 6 turns. Each turn applies the context window, calls the model with the tools, and runs every tool call of the reply through the tool executor, in order. A reply without a tool call ends the step and is its report, with one exception: a first reply that calls no tool, before any tool has been used, is answered once with a prompt to act ("You have not used any of your tools yet, so nothing has been done..."), since small models open by announcing what they will do. A second reply without a tool is accepted.

When the 6 turns are used up, the subagent is told it has no turns left and asked for its report, and one last call runs without tools. Without that turn, a model in the middle of its work writes its next call as text and that text becomes the report.

Any `<tool_call>` text left in a report is removed. If nothing is left, the report becomes the last real tool result, up to 1,200 characters, with a note that the step ran out of turns before writing its report.

## Context window

The subagent keeps every message in its memory, and the model sees a window over it with two limits: 24 messages, four per turn, and 12,000 characters of tool results. `MiddlewareContextCompaction` injects a `CompactToolResultsPolicy` before each call:

- Once the tool results hold more than 12,000 characters, the older ones are replaced, oldest first, by a one-line note naming the tool and the length that was removed, until the rest fit. The two newest stay whole, and every call keeps its result, so the model still sees what it did and that it can call the tool again.
- Once the window reaches 24 messages, the oldest are dropped two at a time, except the first: the task never leaves the window.

Tool results are what grows a subagent's prompt, since every turn sends the whole window again: a page or a file read once is otherwise carried through every later turn. On Bedrock, a run that looked up an algorithm, implemented it and tested it used 80,580 input tokens across its subagents before, and 60,577 with compaction (25% fewer), its largest prompt falling from 9,428 to 8,196 tokens. A run whose tool results stayed under the budget was not changed. The system prompt is not part of the window and always stays. Only the window is compacted: the memory keeps every result whole, and probes read the memory.

## Tool executor

`ToolExecutor` resolves a call by its name, validates the arguments against the tool's Pydantic input model, runs the tool and wraps the result in a tool message for the next turn. An unknown tool, arguments that fail validation and an exception inside the tool all come back as a tool message with `status="error"` and the error text, so the model can read it and change its call.

Every result then passes through the executor's result middlewares, in order, inside the span of the call. By default there are two:

- `MiddlewareToolResultInspection` inspects a successful result for the threat its tool names: `web_search` and `fetch_url` for injection, since their content comes from outside the run, and `search_documents` for poisoning, since it was stored before the run. Results of the other tools are not inspected. It runs in monitor mode, like the [security layer](planning.md#security), and never changes the result.
- `MiddlewareToolResultLimit` caps a result at 16,000 characters, whatever the tool returned, and says in the result that it was cut and from how long. Each tool already bounds its own output; this is the limit that holds for all of them. It runs after the inspection, so the check reads the whole result.

## Results and evidence

A subagent returns an `OperationSubagentResult`: the task's id, the type, the report as text, a status (`success` or `error`) and its evidence. The evidence is what the [probes](probes.md) of its type checked for themselves around the loop: pages really read, files really written, tests really run. When the step messaged another worker, the evidence also says how many messages the system carried. Report and evidence are kept apart because they are not equally reliable: the report is what the model says, the evidence is what happened. A failed step has no evidence.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Turns with tools | 6, then 1 without | `SUBAGENT_MAX_ITERATIONS` |
| Context window | 24 messages | `build_deep_agent` (`4 * SUBAGENT_MAX_ITERATIONS`) |
| Messages dropped per overflow step | 2 | `MiddlewareContextCompaction(step = 2)` |
| Characters of tool results in the window | 12,000 | `SUBAGENT_TOOL_RESULT_CHARS` |
| Newest tool results never cleared | 2 | `SUBAGENT_KEEP_TOOL_RESULTS` |
| Characters of one tool result | 16,000 | `ToolExecutor.MAX_RESULT_CHARS` |
| Last tool result kept in an empty report | 1,200 characters | `OperationSubagent.LAST_RESULT_CHARS` |
| Temperature | 0.3, reasoning off | `build_deep_agent` |
| Messages to a peer per step | 2 | `SUBAGENT_MAX_PEER_MESSAGES` |

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_layer_subagents.py` | `OperationSubagentsLayer`: slots, runs and results |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent.py` | `OperationSubagent`: the ReAct loop |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_blueprint.py` | `OperationSubagentBlueprint` |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagents_factory/operation_subagent_factory.py` | `OperationSubagentFactory` |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_result.py` | `OperationSubagentResult` |
| `app/intelligence/agents/deep_agent/prompts/subagent_*.py` | the role, shared, task, act and report prompts |
| `app/intelligence/tools/tool_executor.py` | `ToolExecutor` |
| `app/intelligence/middleware/context_window_middleware/middleware_context_compaction.py` | `MiddlewareContextCompaction` |
| `app/intelligence/memory/short_term_memory/context_window/context_window_operation/context_window_policy_compact_tool_results.py` | `CompactToolResultsPolicy` |
| `app/intelligence/memory/short_term_memory/context_window/context_window_operation/context_window_operation_clear_tool_results.py` | `ContextWindowOperationClearToolResults` |
| `app/intelligence/middleware/tool_result_middleware/middleware_tool_result_inspection.py` | `MiddlewareToolResultInspection` |
| `app/intelligence/middleware/tool_result_middleware/middleware_tool_result_limit.py` | `MiddlewareToolResultLimit` |
| `app/server/builders/agent_builder/agent_builder.py` | `build_deep_agent`, `subagent_tool_factories`: toolsets, probes, models and limits |

Tests: `tests/unit/agents/deep_agent/test_operation_subagent.py`, `test_operation_subagents_layer.py` and `test_operation_subagent_factory.py`, `tests/unit/tools/test_tool_executor.py` and the tests of each tool under `tests/unit/tools/`, `tests/unit/middleware/test_middleware_sliding_window.py`.

## Trace

Each subagent is a span named by its type, with the task's id, the slot and the instruction, closed with the status, the report and the evidence. The slot's lease and release are events of their own. Inside the span, a Workspace step lists the files already in the sandbox, a Peer step names the worker it can message, and a Setup step holds the tools, the probes, the turn cap, the system prompt and the task message. Each turn is a step holding its context window (messages in the window against messages remembered), the model call and a span per tool call with its arguments, status and result, the security check of the result inside it. A reminder to act, running out of turns and a cleaned report are steps of their own, and each probe has a step before and after the loop, the latter with the facts it found.

Before a task starts, an Inputs step lists the reports it receives, and every task that was not run leaves a step saying which failed step it was waiting for. The layer closes with a Schedule step: the time each task took, their sum, the wall time of the layer and the ratio between the two, which is how much the graph ran in parallel.

When the window is compacted, a "Tool results cleared" step records how many results were replaced and how many characters that saved, and a result cut by the executor leaves a "Result cut" step with its full length.
