# Agent-to-agent messages

A TEST or REVIEW subagent that finds a bug can ask the CODE subagent that wrote the code to fix it, instead of only reporting the bug. The coder receives the message with its earlier work still in its memory, changes the files in the run's workspace with its own tools and answers with what it changed. The tester then checks the fix with its own tools. Apart from these messages, every subagent of a run works in isolation, on its own instruction and the user's goal.

## Peering

`OperationSubagentPeering` says which subagents may message which, and how the messages travel. It is plain data, set in `build_deep_agent`:

- `peers`: TEST messages CODE, and REVIEW messages CODE. A type that is not a key never sends. RESEARCH neither sends nor receives, so text from the web never reaches the subagent that writes code.
- `max_messages`: 2 per step. Every message makes the coder run again, so the cap bounds how long a step can take.
- `interaction_type`: DOCKER when the pool is `SandboxPoolDocker`, HOST otherwise, which means the in-memory pool and the Lambda pool on AWS.

A subagents layer without a peering runs every subagent in isolation.

## Keeping the author

The subagents layer runs the tasks of a run in order. When a CODE step ends successfully, the layer keeps that subagent and its sandbox slot instead of releasing the slot. A later CODE step replaces it, and the older one's slot is released. A failed CODE step is never kept. When the layer ends, every kept subagent's slot is released in a `finally` block, so no slot outlives the run.

While a later step runs, the run holds two slots. If the pool has none left when a CODE, TEST or REVIEW step needs one, the layer releases the kept subagents and leases again; that step and the ones after it run without a peer. These steps run one at a time, so the kept subagents are idle whenever one of them asks; a RESEARCH step running beside them never releases them. When no subagent is kept, a full pool fails only the step that asked (see [sandbox](sandbox.md)).

## The message_worker tool

When a TEST or REVIEW step starts and a coder is kept, the layer builds an interaction with the coder on the left and the new subagent on the right, and a `ToolMessageWorker` bound to it. The subagent factory adds the tool to the step's toolset and appends `SUBAGENT_PEER_PROMPT` to its system prompt. The prompt tells the model to send the exact failing case (file, function, input, expected and actual result) and ask for a fix, not to change the code itself, to check the fix with its own tools, not to ask what its tools can show, and to say in its report what was fixed and what is still wrong.

The tool takes one argument, `message`. It knows no agent and no transport: it calls a `send` function the layer gives it. Its answer is the coder's reply, followed by a reminder to check what the coder says it changed. After 2 delivered messages it stops sending and tells the model to check the changes with its own tools and write its report. A connection or delivery that fails raises inside the tool, which `ToolExecutor` turns into an error result, so the step continues without the answer, and the failed message does not count against the cap.

The coder receives the message inside `SUBAGENT_PEER_MESSAGE_TEMPLATE`, which names the sender and asks it to fix the code if the problem is real, then answer in a few lines with which files it changed and how, or why nothing needed to change. It answers through its own `execute()`: a full ReAct loop of up to 6 turns with its own tools on the same workspace.

## The interaction

`A2AInteractionBase` holds two agents, a left and a right one, and nothing else, so every exchange has one sender and one receiver. A conversation among more agents would be several interactions.

- `append_left()` and `append_right()` place the agents. A side holds one agent, and one agent cannot be on both sides.
- `establish_connection()` requires both agents and sets up the transport, once. `close_connection()` tears it down. `with` does both.
- `send(sender, message)` is the exchange: the text travels to the other agent, which answers it with `execute()`, and the answer travels back.

The types differ only in `_connect()`, `_disconnect()` and `_transfer()`. `A2AInteractionFactory` builds one from its `A2AInteractionType`.

| Type | Class | Transport |
|---|---|---|
| HOST | `A2AInteractionHost` | the text is handed over in the server process; connecting does nothing |
| DOCKER | `A2AInteractionDocker` | over a network created for the two sandbox containers |

The layer connects on the first message, so a step that sends nothing creates no network, and closes the interaction when the step ends, whether it succeeded or failed. The agents' loops always run in the server; on Docker only the text crosses the containers.

## The Docker transport

`A2AInteractionDocker` takes the container names of the two slots, the coder's and the current step's, and refuses two agents in one container. The sandbox network forbids traffic between containers, so `_connect()`:

1. creates a network for the pair alone, `vela47-a2a-<12 hex characters>`, internal and with an isolated IPv4 gateway like the sandbox network,
2. connects both containers to it,
3. reads each container's address on it with `docker inspect`.

A failure in any step removes what was made and raises. `_disconnect()` disconnects both containers by force and removes the network.

A text crosses once in each direction, carried by two short Python scripts that use only the standard library:

- In the receiving container, `docker exec <container> python -c <receive script> <address> 4747 30` opens a one-shot listener on its address, port 4747, accepts one connection and writes what it receives to stdout. Waiting for the connection and receiving each time out after 30 s.
- In the sending container, `docker exec -i <container> python -c <send script> <address> 4747 30` reads the text from stdin, tries to connect (2 s per attempt, 0.1 s apart) until 30 s have passed, sends the text and closes.

The server waits up to 40 s for each of the two processes. A timeout or a non-zero exit raises with the names of both containers. Neither process outlives the transfer, like every other command in a sandbox.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Who messages whom | TEST to CODE, REVIEW to CODE | `SUBAGENT_PEERS` in `agent_builder.py` |
| Messages per step | 2 | `SUBAGENT_MAX_PEER_MESSAGES`, the default of `OperationSubagentPeering.max_messages` |
| Interaction | DOCKER with `SandboxPoolDocker`, HOST otherwise | `subagent_peering` in `agent_builder.py` |
| Port | 4747 | `A2AInteractionDocker.PORT` |
| Transfer timeout | 30 s, the server waits 40 s | `A2AInteractionDocker.TIMEOUT_SECONDS` |
| Connection attempt | 2 s, 0.1 s apart | `A2A_DOCKER_SEND_SCRIPT` |
| Each `docker` network command | 30 s | `A2AInteractionDocker._docker` |

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_subagent_peering.py` | `OperationSubagentPeering`: peers, message limit, interaction type |
| `app/intelligence/agents/deep_agent/operation_layers/operation_subagents/operation_layer_subagents.py` | `OperationSubagentsLayer`: keeps the author, builds the interaction, releases the slots |
| `app/intelligence/tools/a2a_tools/tool_message_worker/tool_message_worker.py` | `ToolMessageWorker`: the `message_worker` tool and its cap |
| `app/intelligence/agents/a2a_interaction/a2a_interaction_base.py` | `A2AInteractionBase`: left and right agents, connect, send, close |
| `app/intelligence/agents/a2a_interaction/a2a_interaction_host.py` | `A2AInteractionHost`: in-process handover |
| `app/intelligence/agents/a2a_interaction/a2a_interaction_docker.py` | `A2AInteractionDocker`: the pair's network and the socket transfer |
| `app/intelligence/agents/a2a_interaction/a2a_interaction_scripts/` | the send and receive scripts |
| `app/intelligence/agents/deep_agent/prompts/subagent_peer_prompt.py` | `SUBAGENT_PEER_PROMPT`: when to use the tool |
| `app/intelligence/agents/deep_agent/prompts/subagent_peer_message_template.py` | `SUBAGENT_PEER_MESSAGE_TEMPLATE`: the message as the coder sees it |
| `app/server/builders/agent_builder/agent_builder.py` | `subagent_peering`: the peering of the deep agent |

Tests: `tests/unit/agents/a2a_interaction/`, `tests/unit/tools/a2a_tools/test_tool_message_worker.py`, `tests/unit/agents/deep_agent/test_operation_subagents_layer.py` (keeping and releasing the author, the cap, a full pool, a failed connection, the evidence) and `tests/unit/server/builders/test_agent_builder.py`. The Docker network and the socket transfer have no unit tests; verified live against Docker.

## Trace

A step given a peer records it with the interaction type and the message limit. Each exchange is an `a2a_started`/`a2a_finished` span named for its direction, `TEST → CODE`, with the interaction type, the message, the status and the answer. Inside it are the connection on the first message (on Docker the network, both addresses and the port), the delivery of the message, the coder's own turns and tool calls while it answers, and the delivery of the reply; on Docker each delivery holds its socket transfer with both containers, the address, the port and the bytes sent and received. The disconnection follows when the step ends. The step's evidence then states how many messages the system carried to the CODE worker and back (see [probes](probes.md)).

## Limits

- Messages go only from TEST or REVIEW to CODE, and only to a coder of the same run.
- Whether a subagent asks for a fix is the model's decision. The tool and the prompt offer it; nothing makes it ask.
- A kept coder is let go when the pool runs out of slots, and the step runs without a peer.
- On AWS the pool has no containers, so messages are handed over in the server process.
- A network left behind by a server process that crashed is not removed on the next start.
