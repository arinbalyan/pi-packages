---
name: configure-pi-good-themes
description: Use when configuring, installing, updating, troubleshooting, or switching themes for the pi-good-themes Pi UI package, especially good-dark, good-light, automatic appearance switching, or conflicts with another tool-display extension.
---

# Configure pi-good-themes

## Overview

`pi-good-themes` is a Pi UI package. It provides optional rounded editor chrome (disabled by default), self-authored compact tool rendering for Pi's built-in tools, a configurable footer, and themes including `good-dark` and `good-light` that auto-switch to follow device appearance.

Goal: make the package load once, avoid renderer conflicts, and set the intended theme.

## Quick setup

Install the package:

```bash
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes
```

Set the theme in `~/.pi/agent/settings.json`:

```json
{
	"theme": "good-dark"
}
```

Or use Pi's interactive settings:

```text
/settings → Theme → good-dark
```

Configure features in `~/.pi/agent/pi-good-themes.json` (or `$PI_CODING_AGENT_DIR/pi-good-themes.json`). Every key is optional. See the package README for the option table.

## Conflict cleanup

`pi-good-themes` registers its own renderers for Pi's built-in tools (read, grep, find, ls, bash, edit, write). Do not load another standalone tool-display extension at the same time: it overrides the same built-in tools, so the two would double-register and conflict (last load wins).

Check packages:

```bash
pi list
```

If a conflicting tool-display package is present, remove it:

```bash
pi remove <package>
```

## Update

```bash
pi update git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes
```

## Verify

Run a smoke test:

```bash
pi -p "Reply with ok"
```

For interactive UI verification, start Pi and confirm the default prompt has no extra border and the footer hides extension statuses. If the user enabled editor chrome, also confirm the rounded border shows cost, `model · thinking · context%`, working status, and `cwd (branch)`.

## Common issues

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Tool renderer conflict | Another tool-display extension is loaded | `pi remove <package>` |
| Theme not found | Old theme name or package not installed | Use a shipped theme name; reinstall the package |
| Editor chrome not showing | Extension disabled or package filtered | Check `pi list` and `~/.pi/agent/settings.json` package filters |
| Footer missing | `footer.enabled` set to false in config | Set it to `true` or remove the key |
| Theme keeps switching | Automatic appearance switching is active | Unset `PI_GOOD_THEMES_APPEARANCE` or set `appearance.enabled` to false |
| Config ignored | Malformed JSON | Validate `pi-good-themes.json`; bad fields fall back silently |

## Do not

- Do not install another standalone tool-display extension together with `pi-good-themes`.
- Do not edit `~/.pi/agent/settings.json` while Pi is running.

