---
name: pi-good-themes
description: Choose, pair, customize, and validate pi coding agent themes and UI from pi-good-themes using /settings > Theme. Use when selecting light/dark theme pairs, relying on automatic appearance switching, adjusting theme tokens or diff colors, or checking custom theme JSON files against pi's strict schema.
---

# pi-good-themes

`pi-good-themes` ships eight themes in `themes/` plus an extension that adds automatic appearance switching, optional editor chrome and command palette, compact tool rendering, a configurable footer, and inline diff rendering for `edit`/`write`. No extra slash command is added. Select themes through pi's built-in `/settings` > **Theme** menu.

## Available themes

| Theme | Appearance | Palette |
|---|---|---|
| `good-dark` | dark | Terminal-native dark palette, green accent (auto-switch target) |
| `good-light` | light | Terminal-native light palette, green accent (auto-switch target) |
| `midnight-slate` | dark | Deep slate with iris accent, glacier blue, seafoam green, coral red |
| `tokyo-dusk` | dark | Indigo dusk with lavender accent, sky blue, mint teal, peach yellow |
| `ember-noir` | dark | Warm obsidian with amber accent, dusty gold, sage green, terracotta red |
| `forest-terminal` | dark | Deep pine with emerald accent, birch yellow, fern green, clay red |
| `daylight-paper` | light | Warm ivory paper with plum accent, cobalt links, forest green, brick red |
| `frost-alabaster` | light | Cool alabaster with teal accent, indigo links, emerald green, ruby red |

## Select or pair themes

- Interactive: run `/settings` and open **Theme**.
- One-off run: `pi --use-theme midnight-slate` or `pi --use-theme daylight-paper/midnight-slate`.
- Automatic light/dark pair in `~/.pi/agent/settings.json` (light first, dark second):

```json
{
	"theme": "daylight-paper/midnight-slate"
}
```

Recommended pairs:
- `daylight-paper/ember-noir` (warm)
- `daylight-paper/midnight-slate` (balanced)
- `frost-alabaster/tokyo-dusk` (crisp cool)
- `frost-alabaster/forest-terminal` (calm natural)

## Automatic appearance switching

When `good-dark` or `good-light` is active, the extension switches between them to follow the device appearance (macOS system setting, then OSC 11 terminal background, then dark). It leaves any other active theme alone. Force it for one run:

```sh
PI_GOOD_THEMES_APPEARANCE=dark pi
PI_GOOD_THEMES_APPEARANCE=light pi
```

## Features beyond themes

- **Editor chrome:** rounded border with cost, `model · thinking · context%`, working status, and `cwd (branch)`.
- **Command palette:** type `/` on an empty prompt.
- **Tool rendering:** compact renderers for `read`, `grep`, `find`, `ls`, `bash`, `edit`, `write`.
- **Footer:** configurable via `<agent-dir>/pi-good-themes.json`.
- **Diffs:** inline emphasis, paired lines, full-width rows.

All of the above is configured through `<agent-dir>/pi-good-themes.json` (default `~/.pi/agent/pi-good-themes.json`). See the package README for the full option table.

## Customize a theme

1. Copy one JSON file from `themes/` into `~/.pi/agent/themes/<name>.json`.
2. Set `"name"` to match the filename (no `/`, and never `system`).
3. Keep `"$schema": "https://pi.dev/schemas/theme.schema.json"` for editor validation.
4. Edit entries in `vars` (prefer `okhsl(h s% l%)` so hues stay balanced and in gamut, or use hex).
5. Pi hot-reloads the active user theme from `~/.pi/agent/themes/<name>.json`. Run `/reload` for themes loaded from elsewhere.

Key tokens used heavily by the footer and diff renderers:
- Diff foregrounds: `toolDiffAdded`, `toolDiffRemoved`, `toolDiffContext`
- Diff row backgrounds: `toolSuccessBg` (added), `toolErrorBg` (removed)
- Thinking effort badge: `thinkingOff`, `thinkingMinimal`, `thinkingLow`, `thinkingMedium`, `thinkingHigh`, `thinkingXhigh`, `thinkingMax`
- Footer chrome: `accent`, `borderMuted`, `text`, `muted`, `dim`, `success`, `warning`, `error`

## Validate theme JSON

Pi's theme schema is strict:
- Only documented top-level keys are allowed: `$schema`, `name`, `appearance`, `vars`, `colors`, `export`.
- Custom reusable colors belong under `vars`, never directly in `colors` or `export`.
- Color values must be `#rgb`/`#rrggbb`, `oklch(...)`, `okhsl(...)`, ANSI `0`-`255`, `""` (terminal default), or a valid variable name from `vars` with no circular references.
- When working inside this package, run `node --test test/themes.test.ts` to verify every theme in `themes/`.
