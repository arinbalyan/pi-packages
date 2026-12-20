# pi-permission-system

Codex-inspired permission modes for the [pi coding agent](https://pi.dev): every tool call goes through one of three modes.

| Mode | What happens |
|---|---|
| `full` | No prompts. Every tool call runs. |
| `ask` | pi asks you to confirm every tool call. Default mode. |
| `auto-review` | A reviewer model decides allow/deny for each tool call and explains denials. |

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
/permissions                select a mode interactively
/permissions full           disable prompts
/permissions ask            confirm every tool call
/permissions auto-review    let a reviewer model decide
/permissions status         show the active mode and reviewer model
```

Or start with a mode flag:

```sh
pi --permission-mode auto-review
```

The active mode is shown in the footer as `perm: full`, `perm: ask`, or `perm: auto-review`, and is remembered in the session.

In `ask` mode every tool call prompts yes/no. In non-interactive runs without a UI (`-p`, `--mode json`) calls are blocked because nobody can confirm them.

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

- `mode`: `"full"`, `"ask"`, or `"auto-review"`. Optional; default is `"ask"`.
- `autoReview.provider` + `autoReview.model`: reviewer model override. Must be set together. When omitted, the active pi model is used.
- `autoReview.reasoningEffort`: `"off"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, or `"max"`. Default `"low"`.
- `autoReview.timeoutMs`: review timeout, 1000–600000 ms. Default `60000`.

The reviewer sees the proposed tool call, tool annotations, working directory, and recent conversation context. It is instructed to allow read-only inspection and clearly requested safe actions, deny destructive/irreversible/secret/out-of-scope actions, and deny when ambiguous.

If the reviewer model is missing, unauthenticated, errors, times out, or returns an unreadable decision, the extension does not guess: it falls back to asking you in interactive mode, or blocks the call when there is no UI.

## Notes

- `mode` in config is only the initial default; a mode chosen with `/permissions` is stored in the session branch and restored on resume.
- The `--permission-mode` CLI flag overrides session and config values for that run.
- Tool calls include nested calls from other tools.
- Unknown or invalid config fields produce warnings and are ignored.
- This extension needs pi 1.10+ (uses `ctx.modelRegistry.complete` and `blockedKind: "permission"`).

## Development

```sh
node --test test/*.test.ts
```

The package lives in `pi-permission-system/` inside the monorepo. Publish it to npm with `cd pi-permission-system && npm publish`, or push its contents to the `pkg-pi-permission-system` branch with `scripts/publish-package.sh pi-permission-system`.
