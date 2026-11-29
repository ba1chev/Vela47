# Planning

The deep agent answers a request through a pipeline of five layers: security inspects what the run starts from, planning breaks the request into steps, decomposition turns the steps into tasks, the subagents carry out the tasks, and merging writes the answer from their reports. `DeepAgent` never calls a model itself. `OperationPipeline` runs the layers that `OperationPolicyFull` resolves, in that order, and threads one `OperationContext` through them: each layer reads what the earlier ones wrote and writes the one field it owns (`security`, `plan`, `tasks`, `results`, `final`). This page covers the first three layers; the [subagents](subagents.md) and [merging](merging.md) have pages of their own.

## Conversation history

The agent is built for each request and refilled from the stored conversation. Before the new request is added, it takes the last 8 messages of that conversation, each cut to 1,200 characters, and puts them in `context.history`. Planning reads them to understand a follow-up such as "now add tests for it", and merging reads them so the answer continues the conversation. Subagents never see them: each one starts from its own task and nothing else.

## Security

The first layer calls no model. It inspects the user's request for jailbreaking and every earlier answer in the history for poisoning, since planning and merging read those answers again on every turn. The detectors match signatures, after dropping invisible characters, decoding Unicode tag characters and folding look-alike forms (NFKC), so a hidden instruction is read as a model would read it. The layer runs in monitor mode: flagged verdicts go to `context.security` and to the trace, and nothing is changed or refused. What tools bring back during the run is inspected later, in the tool executor (see [subagents](subagents.md)).

## Planning

The planner is one model call. Its messages are the system prompt, the history and the request, in that order.

The system prompt lists the four kinds of worker, one line each, written from `SUBAGENT_CAPABILITIES`: RESEARCH finds information on the web, in the user's documents and in the workspace and cannot change files; CODE creates or edits code files; TEST writes pytest tests and runs them; REVIEW reads files and reports problems and cannot write or run anything. The prompt then asks for:

- an empty list of steps for a greeting, small talk, a question about the conversation, or a question answerable from general knowledge without current information, sources, files or code; merging then answers directly;
- otherwise as few steps as the request needs, never more than 4, with CODE, TEST and REVIEW only for requests about program code;
- every step written as a complete instruction, with the exact names, files and values from the request and what to report back, since a worker sees only its own step, the request and the reports of the steps it depends on;
- for every step, the earlier steps whose reports it needs, and `[]` for steps that need nothing from each other, which then run at the same time;
- one kind of work per step, no two steps doing the same work, and no step that only summarises or writes up the answer.

It ends with the output format and three short example plans: code with a test, a greeting with no steps, and a research question.

### The plan

The reply is an `OperationPlan`: a `goal`, the request restated in one sentence, and an ordered list of `steps`. A step holds:

| Field | Content |
|---|---|
| `index` | Position in the plan, from 0 |
| `description` | The instruction the worker will receive |
| `subagent_type` | `RESEARCH`, `CODE`, `TEST` or `REVIEW` |
| `depends_on` | Indexes of earlier steps whose reports this step needs |

The JSON schema of `OperationPlan` is sent with the call as its output schema, with `maxItems` set to 4 on the steps and `depends_on` required as a list of integers, so a model held to the schema always decides it. Ollama takes it as `format` and holds decoding to it; Bedrock takes it as a JSON schema output format, and a model that rejects it is asked again without. The schema is not pasted into the prompt: its field descriptions are written for developers, and a small model given it planned worse and sometimes copied it back. The examples show the shape instead, and a unit test keeps every field and type the schema allows named in the prompt. Subagent types are strings, not numbers, so the planner writes `CODE` rather than having to remember which number stands for it.

`OutputParserStructured` validates the reply against `OperationPlan`, after unwrapping a reply that arrives whole in a Markdown code block. A malformed plan raises in this layer, and the run fails there rather than in a later layer. A plan longer than 4 steps is cut to its first 4, since not every backend holds decoding to the schema.

## Decomposition

Decomposition calls no model. The planner has already decided what the work is, and a second call would only restate it. Each step becomes one `OperationTask`:

| Field | Content |
|---|---|
| `id` | A new UUID, echoed back by the result so it can be paired with its task |
| `step_index` | The index of the step it came from |
| `subagent_type` | The step's subagent type |
| `instruction` | The step's description, verbatim |
| `goal` | The user's request, as written |
| `depends_on` | The ids of the tasks it waits for and whose reports it receives |

The request travels with every task because a planner rarely repeats every name in every step. "Identify the requirements of the hackathon" no longer says which hackathon, and a worker holding only that step would be left guessing. The request is kept in a field of its own rather than written into the instruction, so the instruction stays what the plan said and the trace shows the step, not the whole request again. The two are joined only when the task is handed to its subagent. Without a plan, the task list stays empty.

### Dependencies

The plan is a graph: each step names the earlier steps it builds on, and the subagents layer runs every step as soon as those have finished, several at once. Decomposition holds the planner's dependencies to three rules before they become tasks:

- **Only earlier steps.** A step can depend only on a step before it in the plan, so the graph has no cycle by construction and the plan's order is always a valid order to run it in. A dependency on a later or unknown step is dropped. A step for which the planner wrote nothing depends on the step before it, which keeps such a plan running in order.
- **The workspace in order.** CODE, TEST and REVIEW change or read the run's shared files, so each of them always waits for the one of these before it, whatever the planner wrote. Two subagents never edit the same workspace at once.
- **RESEARCH reads no reports.** A RESEARCH step depends on nothing. It is the only worker that reads the web, and `fetch_url` may open any address that appears in its task; a report handed to it could carry a link injected into a page another step read, and make that address one it may fetch. CODE, TEST and REVIEW have no network access, so a report cannot lead them anywhere.

In practice, steps that research separate things run together, and the code steps receive what the research found. A request to compare two releases runs its two RESEARCH steps at the same time; a request to look up an algorithm, implement it and test it runs RESEARCH, then CODE with its report, then TEST with both.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Earlier messages passed on | 8 | `build_deep_agent` (`max_context_window_size` of `DeepAgent`) |
| Characters per earlier message | 1,200 | `AgentBase.HISTORY_MESSAGE_CHARS` |
| Steps per plan | 4 | `OperationPlanningLayer.MAX_STEPS` |
| Steps running at once | 3 | `SUBAGENT_MAX_PARALLEL` in `build_deep_agent` |
| Planning temperature | 0.1, reasoning off | `build_deep_agent` |
| Context per model call | 8,192 tokens | `CONTEXT_WINDOW_TOKENS` |
| Model | `qwen3.5:9b` on Ollama, `eu.anthropic.claude-sonnet-5-5` on Bedrock | `MODEL_NAMES` |

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/deep_agent/deep_agent.py` | `DeepAgent`: the conversation and the run |
| `app/intelligence/agents/deep_agent/operation_pipeline.py` | `OperationPipeline`: runs the layers |
| `app/intelligence/agents/deep_agent/operation_policies/operation_policy_full.py` | `OperationPolicyFull`: the five layers and their dependencies |
| `app/intelligence/agents/deep_agent/operation_context.py` | `OperationContext`: the state the layers share |
| `app/intelligence/agents/deep_agent/operation_layers/operation_security/operation_security_layer.py` | `OperationSecurityLayer` |
| `app/intelligence/agents/deep_agent/operation_layers/operation_planning/operation_planning_layer.py` | `OperationPlanningLayer` |
| `app/intelligence/agents/deep_agent/operation_layers/operation_planning/operation_plan.py`, `operation_step.py` | `OperationPlan`, `OperationStep`: the plan and its schema |
| `app/intelligence/agents/deep_agent/operation_layers/operation_decomposition/operation_decomposition_layer.py` | `OperationDecompositionLayer` |
| `app/intelligence/agents/deep_agent/operation_layers/operation_decomposition/operation_task.py` | `OperationTask` |
| `app/intelligence/agents/deep_agent/prompts/planning_system_prompt.py`, `subagent_capabilities.py` | the planner's system prompt and the worker list |
| `app/intelligence/agents/agent_base.py` | `AgentBase`: the bounded history |

Layers are built by `OperationLayersFactory` from their `OperationType`, so the policy names types and never imports a layer class.

Tests: `tests/unit/agents/deep_agent/test_deep_agent.py`, `test_operation_pipeline.py`, `test_operation_context.py`, `test_operation_security_layer.py`, `test_operation_planning_layer.py`, `test_operation_decomposition_layer.py` and `test_operation_layers_factory.py`.

## Trace

The run opens with a conversation memory step: how many earlier messages there were, how many were passed on and how many were cut. The pipeline is a span, and each layer a span inside it, which closes with what the context holds by then: flagged findings, steps, tasks, results and whether there is an answer. The Security layer holds one security event per text it inspected, clean or flagged, with the detector, the source, the text and the verdict. The Planning layer holds the model call (the whole prompt, the schema's title, the reply and the tokens) and a Plan step with the subagent types in order (or "no step needed"), every step, and how many steps were dropped over the cap. The Decomposition layer holds a Tasks step with every task, how many are free to start at once, the edges of the graph, and every change the three rules made to what the planner wrote.
