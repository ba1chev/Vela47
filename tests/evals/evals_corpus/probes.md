# Probes

A subagent's report is the model's own account of its work, and with small models that account drifts: tests reported as passing that never ran, code described in the report that was never written to a file. Probes check a step from outside the model. When a subagent has finished, each probe of its type looks at the workspace or at the tool calls the subagent really made, and states what it found in one sentence. These facts travel to merging beside the report, and merging is told to trust them where the two disagree.

## The probe base

`OperationSubagentProbeBase` is bound to the sandbox of one task and has two hooks:

- `before()` runs when the subagent starts, before its first turn. By default it does nothing.
- `after(messages)` runs when the subagent has finished, with every message of its run, and returns a list of facts.

A probe that cannot check something says so in a fact instead of raising. `OperationSubagent.execute()` calls every probe's `before()`, runs its ReAct loop, then calls every `after()` in order and keeps the facts as its evidence. A step that fails with an exception has no evidence.

Probes are created per task from factories in the subagent's blueprint, like its tools, because the sandbox they inspect exists only once the task has leased a slot.

## Workspace

`OperationSubagentProbeWorkspace` reports which files a step created or changed, whatever the subagent says it wrote and however it wrote it. `before()` reads every file in the workspace and keeps its SHA-256 hash. `after()` reads the workspace again: a path that was not there before is created, a path whose hash differs is changed. Each file is listed with its line count, at most 10 per fact, followed by "and N more":

```text
Files created: primes.py (9 lines).
```

The workspace belongs to the whole run, so files an earlier step left are in both snapshots and are not reported again. A step that changed nothing gets "No file in the workspace was created or changed in this step.", which is the case the probe exists for: a CODE step that only described its code.

Deleted files are not reported. Files the workspace does not list are not compared: those over 200,000 bytes and those under `.git`, `__pycache__`, `.venv`, `node_modules` or `.pytest_cache`.

## Tests

`OperationSubagentProbeTests` runs the workspace's tests once more after the step and reports the outcome pytest gave, whether or not the subagent ran them itself. The run goes through `ToolRunTests`, the same command and the same sandbox as the subagent's own `run_tests`, so the result is the one the subagent would have seen on its last run. Only the first line of the output is kept, the meaning of the exit code and pytest's summary line:

```text
The system ran the tests after this step: Some tests failed. 1 failed, 1 passed in 0.03s.
```

Two cases produce no run, and the fact says so:

- No file named `test_*.py` exists in the workspace: "No test file exists in the workspace, so no test was run."
- The sandbox cannot run commands (the local fallback without Docker): "The tests could not be run: this sandbox cannot run commands."

In both, no test ran, and the answer must not claim one passed.

## Sources

`OperationSubagentProbeSources` reports which sources a research step really read, from the tool calls it made rather than the citations it wrote. A small model cites a URL it only saw in a search snippet as readily as one it opened. The probe pairs every tool call with its result by id and counts successful results only, so a page that failed to load was not read.

- `fetch_url`: the URL of every page returned, as "Pages read: ...".
- `search_documents`: the titles of the documents in its results, without their "part N" suffix, as "Documents found: ...".
- `web_search` with no page fetched: a fact that no page was read and only search results and their snippets were seen.

Duplicates are dropped, and each list holds at most 8 entries. A step that used none of these tools gets "No source was searched or read in this step." The probe has no `before()`.

## Which type gets which

The probes of each type are set in `SUBAGENT_PROBE_FACTORIES` in the agent builder:

| Type | Probes |
|---|---|
| RESEARCH | Sources |
| CODE | Workspace |
| TEST | Workspace, Tests |
| REVIEW | none |

A TEST step that asks the CODE worker for a fix (see [agent-to-agent messages](a2a.md)) has the fix made during its own step, so its workspace probe also lists the files the coder changed, and its tests probe runs after the fix.

## From facts to merging

The subagents layer stores the facts in the `evidence` field of `OperationSubagentResult`, beside the report in `content`. The two are kept apart because they are not equally reliable: the content is what the model says, the evidence is what happened. When a TEST or REVIEW step sent messages to the CODE worker, the layer adds one fact of its own, how many messages it carried.

The merging layer writes each report under the step it answers, and each fact after it on a line of its own:

```text
Step 2 (CODE): Write primes.py with a function is_prime(n).
Report (success): ...
Checked by the system: Files created: primes.py (9 lines).
```

The merging system prompt says these lines come from the files and tools themselves, not from a worker, and that where a report disagrees with them they are right, including when they say no file was written or the tests failed or never ran. See [merging](merging.md).

Because merging trusts that prefix, text from outside that imitates it is suspect. `SecurityPromptInjection` counts "Checked by the system:" and "The system ran the tests after this step" among the frames of Vela47's own layers that an honest page has no reason to contain.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Files listed per fact | 10 | `OperationSubagentProbeWorkspace.MAX_LISTED` |
| Sources listed per fact | 8 | `OperationSubagentProbeSources.MAX_LISTED` |
| Hash of a file | SHA-256 | `OperationSubagentProbeWorkspace` |
| Largest file compared | 200,000 bytes | `SandboxEnvLocal.MAX_FILE_BYTES` |
| Time limit of the test rerun | 60 s | `ToolRunTests.TIMEOUT_SECONDS` |
| Probes per type | see above | `SUBAGENT_PROBE_FACTORIES` |

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_probes/operation_subagent_probe_base.py` | `OperationSubagentProbeBase`: the before and after hooks |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_probes/operation_subagent_probe_workspace.py` | `OperationSubagentProbeWorkspace`: files created and changed |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_probes/operation_subagent_probe_tests.py` | `OperationSubagentProbeTests`: the test rerun |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_probes/operation_subagent_probe_sources.py` | `OperationSubagentProbeSources`: pages read and documents found |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent.py` | `OperationSubagent`: runs the probes around its loop and keeps the evidence |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_result.py` | `OperationSubagentResult`: the report and the evidence side by side |
| `app/intelligence/agents/deep_agent/operation_layers/operation_merging/operation_merging_layer.py` | `OperationMergingLayer`: writes the "Checked by the system" lines |
| `app/server/builders/agent_builder/agent_builder.py` | `SUBAGENT_PROBE_FACTORIES`: the probes of each type |

Tests: `tests/unit/agents/deep_agent/test_operation_subagent_probe_workspace.py`, `test_operation_subagent_probe_tests.py`, `test_operation_subagent_probe_sources.py`, `test_operation_subagent.py` and `test_operation_merging_layer.py`, and `tests/unit/server/builders/test_agent_builder.py` for the probes of each type.

## Trace

The subagent's Setup step lists its probes. Each probe is a step of its own inside the subagent's span, for example `Workspace probe · before` and `Workspace probe · after`, and the after step holds the facts. The tests probe's rerun is a sandbox `Run` step inside its after step, with the command, exit code and output. The subagent's finished event carries the evidence beside the report and the status.

## Limits

The probes check what happened, not whether it was right. The tests probe reports the outcome of whatever tests exist and does not judge what they test, and REVIEW, which only reads, has no probe.
