# Sandbox

The CODE and TEST subagents write code, and TEST runs it. That code comes from a model, so it never runs in the server process or on the host. The sandbox is where a subagent's tools take effect, the files it writes and the commands it runs; the subagent's own loop stays in the server.

## The run's directory

Each run has a directory on the server, `<base>/<run_id>`, where the base is a temporary directory with the prefix `vela47-`. Every subagent of the run works on it, so the files a CODE step writes are there for the TEST step after it. Reading, writing and listing files always happen in that directory, through `SandboxEnvLocal`, which:

- resolves every path coming from a model and refuses one that leads outside the directory,
- reads at most 200,000 bytes per file,
- leaves `.git`, `__pycache__`, `.venv`, `node_modules` and `.pytest_cache` out of listings.

Only `run()` differs between the environments:

| Environment | `run()` |
|---|---|
| `SandboxDocker` | in a container, over a copy of the run's directory |
| `SandboxLambda` | in a Lambda function, over a copy sent with the request |
| `SandboxEnvLocal` | refuses |

A command's result is a `SandboxCommandResult`: the exit code, stdout and stderr combined, and whether it timed out. A failed command is a result, not an exception, so the model reads the output and reacts. Output over 8,000 characters keeps the first 2,000 and the last 6,000, with the number of characters cut in between.

## Pool and slots

`SandboxPoolBase` is a fixed number of slots, filled once when the server starts. The subagents layer leases a slot with `acquire()` for each task, gets the task's environment with `env_for(slot, run_id)` and gives the slot back with `release()`; `available` is the number of free slots. The pool never grows. When every slot is leased, `acquire()` raises instead of waiting, and the task that asked becomes an error result while the rest of the run goes on. Releasing a free slot is harmless, so the layer releases in a `finally` block. Leasing is guarded by a lock, and the fixed size caps how many subagents run at once across all users; one run uses at most three at a time, plus one kept for agent-to-agent messages.

A slot is leased per task while the directory belongs to the run. A run that keeps a CODE subagent for [agent-to-agent messages](a2a.md) holds two slots.

`build_sandbox_pool` picks the pool at startup: the Lambda pool on AWS, the Docker pool when `docker info` succeeds, otherwise the in-memory pool with a warning in the log. The server lifespan builds it with a size of 10 (the Docker pool takes its size from the compose file instead), starts it and shuts it down on exit.

## Docker, locally

`SandboxPoolDocker` reads its slots from the Compose project `vela47-sandbox` in `deploy/images/local/sandbox/docker-compose.yaml`, through `docker compose config`. Every service is one slot, entered by its `container_name`; a service without one is refused. The file defines 10, `vela47-slot-0` to `vela47-slot-9`. `start()` runs `docker compose up --detach --build --force-recreate --remove-orphans --wait`, so the image is rebuilt from cache and every container is recreated, and nothing a previous process left inside one survives. `shutdown()` brings the project down. The containers sit idle on `sleep infinity` and are entered with `docker exec`.

Each container has 512 MB of memory, 1 CPU and at most 256 processes, and runs the image built from the Dockerfile beside the compose file: `python:3.12-slim` pinned by digest, with pytest 9.2.0. The containers have no route out, so anything code needs at run time has to be in the image.

The network, `172.30.47.0/24`, gives each container a fixed address, `172.30.47.10` to `172.30.47.19`, and nothing to reach with it:

- `internal: true`: there is no route out of the network.
- `gateway_mode_ipv4: isolated`: the host has no address on it. An internal network otherwise still reaches every service the host listens on.
- `enable_icc: "false"`: no traffic between containers, so one user's code cannot reach the container running another user's.

`SandboxDocker.run()` takes three steps for every command:

1. **Copy in.** The run's directory is packed as a tar and streamed on the stdin of `docker exec -i <container> sh -c "rm -rf /workspace && mkdir -p /workspace && tar -x -C /workspace"`, within 30 s.
2. **Run.** `docker exec -w /workspace <container> sh -c <command>`, with the command's time limit, 60 s by default. A command that exceeds it returns exit code -1 and is marked as timed out.
3. **Sweep.** Always, also after a failure: `kill -9 -1; rm -rf /workspace` within 10 s, which kills every process but the container's keep-alive and deletes the workspace.

Nothing a command writes comes back to the run's directory, and nothing it starts outlives it.

There is no bind mount because the containers are shared by every user's runs and a mount is fixed when a container starts. Reaching every run's files through a mount would mean mounting all of them in every container. A copy per command exposes only the run the command belongs to.

## Lambda, on AWS

`SandboxPoolLambda` keeps 10 slots over one function, `vela47-<environment>-sandbox`. There is nothing to start or stop: Lambda brings up an environment per concurrent request. The slots keep the pool's contract, so at most 10 commands run at once. The boto3 client waits up to 150 s for an answer and makes up to 3 attempts.

`SandboxLambda.run()` sends one JSON request: the run's directory as a gzipped tar in base64, the command and its time limit. A request over 6,000,000 bytes is refused before it is sent, since Lambda takes at most 6 MB per request. An unreachable function or a function error becomes a result with exit code -1.

The handler in `deploy/images/aws/sandbox/handler.py` empties `/tmp/workspace`, unpacks the archive there with tarfile's `data` filter, runs the command with `/bin/sh -c` in a new session and kills the process group when the time limit passes. Lambda reuses a warm environment for the next request, which can be another user's, so before it answers the handler kills every process and empties `/tmp`, the only place a command can write to.

The function is defined in `deploy/terraform/modules/app/sandbox.tf`. Its image, built from `deploy/images/aws/sandbox/`, is the Lambda Python 3.15 base pinned by digest with pytest 9.2.0, for arm64. It has 512 MB of memory and a 90 s timeout: 60 s for the command, the rest for copying the workspace in. It sits in the private subnets behind a security group with no rules at all; the empty egress list removes the allow-all rule AWS adds to a new group, so nothing reaches the function and it reaches nothing. Its IAM role has only `AWSLambdaVPCAccessExecutionRole`, so code it runs cannot call anything in AWS. The server's task role may invoke this function and no other.

## The local fallback

Without Docker, `SandboxPoolInMemory` keeps 10 slots that provision nothing, and each environment is a `SandboxEnvLocal` on the run's directory. The file tools work. `run()` raises, because running model-written code there would run it with the server's privileges, so `run_tests` returns an error to the model and the tests probe reports that the tests could not be run.

## Tools that run commands

Only `run_tests`, a TEST tool, calls `run()`, and the [tests probe](probes.md) runs the tests again through it. The command is built by the tool, never by the model:

```text
PYTHONDONTWRITEBYTECODE=1 python -m pytest -q --no-header --tb=short --color=no -p no:cacheprovider [path] [-k keyword]
```

The path and keyword are shell-quoted, and a path outside the workspace is refused. The result leads with what the exit code means and pytest's summary, then the output cut to its first 1,000 and last 3,000 characters. The file tools (`list_files`, `read_file`, `write_file`, `edit_file`, `write_test`, `search_files`) work on the run's directory and execute nothing.

## Parameters

| Parameter | Value | Where |
|---|---|---|
| Slots | 10 | `SANDBOX_POOL_SIZE` in `server_lifespan.py`; the services of `docker-compose.yaml` for Docker |
| Container limits | 512 MB, 1 CPU, 256 processes | `docker-compose.yaml` |
| Sandbox network | `172.30.47.0/24` | `docker-compose.yaml` |
| Command time limit | 60 s | `SandboxEnv.run`, `ToolRunTests.TIMEOUT_SECONDS` |
| Copy in, sweep | 30 s, 10 s | `SandboxDocker` |
| `compose up` | 900 s | `SandboxPoolDocker` |
| Output cap | 8,000 characters, 2,000 of them from the head | `sandbox_env_utils.py` |
| Largest file | 200,000 bytes | `SandboxEnvLocal.MAX_FILE_BYTES` |
| Largest Lambda request | 6,000,000 bytes | `SandboxLambda.MAX_PAYLOAD_BYTES` |
| Lambda client read timeout, attempts | 150 s, 3 | `SandboxPoolLambda` |
| Lambda memory, timeout | 512 MB, 90 s | `deploy/terraform/modules/app/variables.tf` |

## Code

| File | Class |
|---|---|
| `app/intelligence/sandbox/sandbox_pool_base.py` | `SandboxPoolBase`: lease, release, availability |
| `app/intelligence/sandbox/sandbox_pool_docker.py` | `SandboxPoolDocker`: the Compose project's containers |
| `app/intelligence/sandbox/sandbox_pool_lambda.py` | `SandboxPoolLambda`: slots over the Lambda function |
| `app/intelligence/sandbox/sandbox_pool_in_memory.py` | `SandboxPoolInMemory`: slots without commands |
| `app/intelligence/sandbox/sandbox_env/sandbox_env_local.py` | `SandboxEnvLocal`: the run's directory, path confinement |
| `app/intelligence/sandbox/sandbox_env/sandbox_docker.py` | `SandboxDocker`: copy in, run, sweep |
| `app/intelligence/sandbox/sandbox_env/sandbox_lambda.py` | `SandboxLambda`: one invocation per command |
| `app/intelligence/sandbox/sandbox_env/sandbox_env_utils.py` | `cap_sandbox_output`, `archive_sandbox_directory` |
| `app/intelligence/tools/subagent_tools/tool_run_tests/tool_run_tests.py` | `ToolRunTests`: the only tool that runs a command |
| `app/server/builders/sandbox_builder/sandbox_builder.py` | `build_sandbox_pool`: picks the pool |
| `deploy/images/local/sandbox/docker-compose.yaml` | the 10 containers and their network |
| `deploy/images/aws/sandbox/handler.py` | the Lambda handler |
| `deploy/terraform/modules/app/sandbox.tf` | the function, its security group and role |

Tests: `tests/unit/sandbox/` (slots, the three pools, the copy archive, the local environment, the output cap, `SandboxLambda` against a stub client, the Lambda handler) and `tests/unit/tools/subagent_tools/test_tool_run_tests.py`. The Docker commands themselves (compose up, copy in, exec, sweep) have no unit tests; verified live against Docker.

## Trace

Every lease is a `sandbox_acquired` event (slot, container or function, pool, free slots, task) and every release a `sandbox_released` event. The subagent's span opens with a Workspace step: the environment, its identifier (the container name, `lambda-slot-N` or `local-slot-N`), the run id and the files already there. Every command is a `Run · <command>` step with the time limit, exit code, whether it timed out and the output. On Docker it holds the copy (files and archive size) and the sweep; on Lambda the files and the request size. A pool that ran out while a CODE subagent was kept records which kept subagents gave their slot back.

## Limits

Locally the sandbox containers run as root, and the server container reaches Docker through the host's Docker socket mounted into it (`deploy/terraform/modules/docker_app/main.tf`), which is equivalent to root on the host. Run directories are never deleted while the server runs.
