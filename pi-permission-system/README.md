# pi-permission-system

Codex-inspired permission modes for the [pi coding agent](https://pi.dev): every tool call goes through one of four modes.

| Mode | What happens |
|---|---|
| `full` | No prompts. Every tool call runs. |
| `ask` | pi asks you to confirm every tool call. |
| `auto-review` | A reviewer model decides allow/deny for each tool call and explains denials. Default mode. |
| `autopilot` | Auto-review plus autonomous task continuation. |

## Install

From npm:

```sh
pi install npm:@arinbalyan/pi-permission-system
```

From GitHub (single package branch of the monorepo):

```sh
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-permission-system
```

Or from a local checkout:

```sh
pi install ./pi-permission-system
```

Try it for one invocation without installing:

```sh
pi -e ./pi-permission-system
```

## Use

Switch modes with `/permissions`:

```text
/permissions                select a mode interactively (including Autopilot)
/permissions full           disable prompts
/permissions ask            confirm every tool call
/permissions auto-review    let a reviewer model decide
/permissions autopilot      turn on Autopilot (auto-review + continuation)
/permissions status         show the active mode and reviewer model
```

Or start with a mode flag:

```sh
pi --permission-mode auto-review
```

The active mode is shown in the footer as `perm: full`, `perm: ask`, `perm: auto-review`, or `perm: autopilot (auto-review)` and is remembered in the session. Default is `auto-review`. Choosing `full`, `ask`, or `auto-review` in `/permissions` turns Autopilot off.

In `ask` mode every tool call prompts yes/no. In non-interactive runs without a UI (`-p`, `--mode json`) calls are blocked because nobody can confirm them.

## Autopilot

Autopilot is the fourth `/permissions` mode: it combines `auto-review` tool approvals with autonomous continuation, keeping the agent working through implementation, checks, and iteration until it marks the task complete, reports a blocker, or reaches the continuation limit. Enabling Autopilot automatically sets the permission mode to `auto-review`.

```text
/autopilot                  turn Autopilot on
/autopilot on               turn Autopilot on
/autopilot off              turn Autopilot off
/autopilot status           show Autopilot state and limits
/autopilot limit 10         change max automatic continuations for this session
```

Or start with flags:

```sh
pi --autopilot
pi --autopilot --autopilot-max-continues 5
```

When Autopilot is enabled, every user prompt starts an autonomous task. The extension injects a private instruction telling the agent to work through the task without asking for confirmation, and to end its final message with `[AUTOPILOT_DONE]` when the outcome is complete or `[AUTOPILOT_BLOCKED]` when genuinely blocked. Those markers are stripped before the final assistant message is stored or shown.

If the agent finishes a response without either marker, the extension appends a private continuation prompt and requests another step, up to `maxContinues` (default `10`). It stops when:

- the agent marks the task complete or blocked;
- the continuation limit is reached;
- the run fails or is aborted;
- Autopilot is turned off.

With `stayInAutopilot: true` (default), Autopilot stays on after a task ends, so the next prompt is autonomous too. Set it to `false` to turn Autopilot off automatically when a task ends (complete, blocked, or limit reached).

### Permissions with Autopilot

Autopilot always pairs with `auto-review`: enabling it switches the permission mode to `auto-review` so tool calls are reviewed automatically while the task continues. `full` and `ask` remain separate permission modes; choosing either in `/permissions` turns Autopilot off.

If `auto-review` is unavailable, errors, or returns an unreadable decision while an Autopilot task is active, the call is denied rather than opening an interactive prompt. In non-interactive runs (`-p`, `--mode json`) Autopilot works with the reviewer model without needing manual approval.

The footer shows both states: `perm: autopilot (auto-review)` and `autopilot: on`, with progress such as `autopilot: on (2/10)` while a task is active.

### Autopilot config

Add an `autopilot` object to `permission-system.json`:

```json
{
	"autopilot": {
		"enabled": true,
		"maxContinues": 10,
		"stayInAutopilot": true
	}
}
```

- `autopilot.enabled`: start sessions with Autopilot on. Default `false`.
- `autopilot.maxContinues`: maximum automatic continuations per task, `1`–`100`. Default `10`.
- `autopilot.stayInAutopilot`: remain in Autopilot after a task ends. Default `true`. Set `false` to turn Autopilot off after a task completes, is blocked, or hits the limit.

`--autopilot` enables Autopilot for that invocation, `--autopilot-max-continues N` overrides the limit, and `/autopilot limit N` changes it for the current session.

## Auto-review

By default, auto-review uses **pi's own active model and connection** — the same provider, credentials, and model as the current session. No extra API key or setup is needed.

To use a different model for review, create `permission-system.json` in your pi agent directory (`~/.pi/agent/permission-system.json`, or the directory set by `PI_CODING_AGENT_DIR`):

```json
{
	"mode": "auto-review",
	"autoReview": {
		"provider": "anthropic",
		"model": "claude-haiku-4-5",
		"reasoningEffort": "low",
		"timeoutMs": 60000
	}
}
```

Project-local config is also read from `<project>/.pi/permission-system.json` after the project is trusted. Project values override global values; leave out `autoReview` to keep using the active model.

Config fields:

- `mode`: `"full"`, `"ask"`, or `"auto-review"`. Optional; default is `"auto-review"`. Enabled `autopilot` switches the session to `"auto-review"`.
- `autoReview.provider` + `autoReview.model`: reviewer model override. Must be set together. When omitted, the active pi model is used.
- `autoReview.reasoningEffort`: `"off"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, or `"max"`. Default `"low"`.
- `autoReview.timeoutMs`: review timeout, 1000–600000 ms. Default `60000`.

The reviewer sees the proposed tool call, tool annotations, working directory, and recent conversation context. It is instructed to allow read-only inspection and clearly requested safe actions, deny destructive/irreversible/secret/out-of-scope actions, and deny when ambiguous.

If the reviewer model is missing, unauthenticated, errors, times out, or returns an unreadable decision, the extension does not guess: it falls back to asking you in interactive mode, or blocks the call when there is no UI. While an Autopilot task is active, it blocks the call instead of opening a prompt.

## Notes

- `mode` and Autopilot on/off state chosen in a session are stored in the session branch and restored on resume.
- The `--permission-mode`, `--autopilot`, and `--autopilot-max-continues` CLI flags override session and config values for that run.
- Project-local `autopilot` settings override global ones field by field, like `autoReview`.
- Tool calls include nested calls from other tools.
- Unknown or invalid config fields produce warnings and are ignored.
- This extension needs pi 1.10+ (uses `ctx.modelRegistry.complete` and `blockedKind: "permission"`).

## Development

```sh
node --test test/*.test.ts
```

The package lives in `pi-permission-system/` inside the monorepo. Publish it to npm with `cd pi-permission-system && npm publish`, or push its contents to the `pkg-pi-permission-system` branch with `scripts/publish-package.sh pi-permission-system`.
