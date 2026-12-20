# pi-good-themes

Curated dark and light themes for the [pi coding agent](https://pi.dev), plus a full UI suite: automatic appearance switching, rounded editor chrome and a command palette, compact tool rendering, a configurable footer, and pristine inline diffs for `edit`/`write`.

## Themes

All themes live in `themes/` and appear automatically in pi's `/settings` > **Theme** selector.

| Theme | Appearance | Style |
|---|---|---|
| `good-dark` | dark | Terminal-native dark palette with green accent (auto-switch target) |
| `good-light` | light | Terminal-native light palette with green accent (auto-switch target) |
| `midnight-slate` | dark | Deep slate with iris accent, glacier blue, seafoam green, and coral red |
| `tokyo-dusk` | dark | Indigo twilight with lavender accent, sky blue, mint teal, and peach yellow |
| `ember-noir` | dark | Warm obsidian with amber accent, copper warning, sage green, and terracotta red |
| `forest-terminal` | dark | Deep pine with emerald accent, birch yellow, fern green, and clay red |
| `daylight-paper` | light | Warm ivory paper with plum accent, cobalt links, forest green, and brick red |
| `frost-alabaster` | light | Cool alabaster with teal accent, indigo links, emerald green, and ruby red |

## Install

From npm:

```sh
pi install npm:@arinbalyan/pi-good-themes
```

The git branch install remains available:

```sh
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes
```

From a local checkout:

```sh
pi install ./pi-good-themes
```

Try it for one run without installing:

```sh
pi -e ./pi-good-themes
```

## Choose a theme

Open `/settings` and select **Theme**, or pass `--use-theme`:

```sh
pi --use-theme midnight-slate
pi --use-theme daylight-paper/midnight-slate
```

### Automatic appearance switching

The extension manages only `good-dark` and `good-light`. When one of them is active, it switches between them to follow the device appearance (macOS system setting first, OSC 11 terminal background as a fallback). It never overrides a theme you picked explicitly.

Force the appearance for one run:

```sh
PI_GOOD_THEMES_APPEARANCE=dark pi
PI_GOOD_THEMES_APPEARANCE=light pi
```

## What the extension renders

### Editor chrome

Enabled by default: a rounded editor border and the `/` command palette. The border carries the session info: on top, `cwd (branch)` with diff stats on the left and live model speed (`tok/s`), `(provider) model • thinking` on the right; on the bottom, the live working status with tokens/cache/cost on the left and the context bar, context usage, and compaction mode on the right. The working status moves through Waiting, Thinking, Streaming, and Using tools as the agent runs. Set `editor.enabled` to `false` for pi's plain built-in prompt.

### Configurable footer

The separate footer lines are hidden by default (`footer.enabled: false`) because the same info lives on the editor border. Set `footer.enabled` to `true` to show the classic two-line block again; it is fully configurable (see below):

- **Line 1:** home-abbreviated project path, git branch, live working-tree diff stats, and right-aligned live model speed (`tok/s`), `(provider) model • thinking`.
- **Line 2:** input/output tokens (`↑`/`↓`), cache read (`R`), cache hit rate (`CH%`), cost (`$`), a context bar, used/total context, and the compaction mode.
- **Line 3+ (off by default):** extension statuses from `footerData.getExtensionStatuses()`, rendered dynamically in pi's order and wrapped at narrow widths when `footer.show.statuses` is `true`.

### Tool rendering

Compact, self-authored renderers for the built-in `read`, `grep`, `find`, `ls`, `bash`, `edit`, and `write` tools (MCP tools keep pi's defaults):

- Headers such as `read path:1-15`, `grep /pattern/ in dir`, `$ command`, `edit path (2 edits)`, `write path (1.2KB)`. Long bash commands wrap to the available width and multiline commands are shown in full so you can see exactly what ran.
- Collapsed output previews (8 lines by default, 10 for bash) with a `… (N more lines, ctrl+o to expand)` hint, and per-tool truncation notices that match pi's wording.
- A live braille spinner and elapsed time for running bash commands.
- `edit`/`write` route through the inline diff engine described below.

### Pristine inline diffs

`edit` and `write` results render as full-width tinted rows with aligned line numbers, a gutter, and a sign. Consecutive removed and added lines are paired by similarity and word-level changes are emphasised inside the row, so `-const total = price * quantity;` next to `+const total = price * count;` highlights only `quantity`/`count`.

### User messages

User messages render as compact left-bar rows with a blank leading line, and the bar color follows the current thinking level.

## Configuration

Settings live in `<agent-dir>/pi-good-themes.json`, where `<agent-dir>` is pi's agent directory (`~/.pi/agent` by default, or `$PI_CODING_AGENT_DIR`). A missing file means defaults. Malformed JSON, wrong types, and unknown keys never crash pi: each field falls back to its default and numbers are clamped.

Complete example:

```json
{
	"appearance": { "enabled": true, "darkTheme": "good-dark", "lightTheme": "good-light" },
	"editor": { "enabled": true, "hideBuiltInWorking": true, "commandPalette": true, "minBodyLines": 2 },
	"userMessage": { "enabled": true, "thinkingColorSync": true },
	"tools": { "enabled": true, "previewLines": 8, "bashPreviewLines": 10, "expandedPreviewMaxLines": 4000 },
	"footer": {
		"enabled": false,
		"layout": "full",
		"separator": " ",
		"statusSeparator": "  │  ",
		"contextBar": { "width": 8, "filled": "━", "empty": "─" },
		"autoCompactLabel": "(auto)",
		"manualCompactLabel": "(manual)",
		"show": { "cwd": true, "branch": true, "gitDiff": true, "speed": true, "provider": true, "model": true, "thinking": true, "tokens": true, "cacheRead": true, "cacheHit": true, "cost": true, "contextBar": true, "context": true, "autoCompact": true, "statuses": false },
		"colors": { "cwd": "text", "branch": "success", "model": "accent", "separator": "dim" }
	},
	"diff": {
		"maxLines": 16,
		"expandedMaxLines": 200,
		"tabWidth": 2,
		"inlineChanges": true,
		"pairChanges": true,
		"lineNumbers": true,
		"rowBackgrounds": true,
		"gutter": "pipe",
		"fullWidthBackground": true,
		"showStats": true,
		"colors": { "inlineEmphasis": "bold" }
	}
}
```

### Options

| Section | Key | Default | Notes |
|---|---|---|---|
| `appearance` | `enabled` | `true` | Auto-switch between the two managed themes |
| | `darkTheme` / `lightTheme` | `good-dark` / `good-light` | Theme names to switch between |
| `editor` | `enabled` | `true` | Rounded editor chrome and palette |
| | `hideBuiltInWorking` | `true` | Hide pi's built-in working row |
| | `commandPalette` | `true` | Open the palette on `/` |
| | `minBodyLines` | `2` | Minimum editor body height (1-10) |
| `userMessage` | `enabled` | `true` | Compact user message styling |
| | `thinkingColorSync` | `true` | Bar color follows the thinking level |
| `tools` | `enabled` | `true` | Custom rendering for built-in tools |
| | `previewLines` | `8` | Collapsed preview lines |
| | `bashPreviewLines` | `10` | Collapsed bash preview lines |
| | `expandedPreviewMaxLines` | `4000` | Expanded cap, `0` shows all |
| `footer` | `enabled` | `false` | Show the classic two-line footer block instead of keeping it hidden |
| | `layout` | `full` | `full`, `compact`, or `minimal` |
| | `lines` | preset | Explicit lines, each an array of segment ids |
| | `show` | all true except `statuses` | Per-segment toggles |
| | `separator` / `statusSeparator` | `" "` / `"  │  "` | Inline and status-row separators |
| | `contextBar` | `8/━/─` | `width` is clamped to 1-40 |
| | `autoCompactLabel` / `manualCompactLabel` | `(auto)` / `(manual)` | Compaction mode labels |
| | `colors` | `{}` | Theme token per role; invalid tokens fall back |
| `diff` | `maxLines` / `expandedMaxLines` | `16` / `200` | Collapsed and expanded diff limits |
| | `tabWidth` | `2` | Tab expansion width (1-16) |
| | `inlineChanges` / `pairChanges` | `true` | Inline emphasis and line pairing |
| | `lineNumbers` / `rowBackgrounds` | `true` | Gutter numbers and tinted rows |
| | `gutter` | `pipe` | `pipe`, `bar`, or `none` |
| | `fullWidthBackground` / `showStats` | `true` | Pad rows to the width and show `+N -M` |
| | `colors` | `{}` | Diff fg/bg overrides and `inlineEmphasis` |

Footer segments: `cwd`, `branch`, `gitDiff`, `speed`, `provider`, `model`, `thinking`, `tokens`, `cacheRead`, `cacheHit`, `cost`, `contextBar`, `context`, `autoCompact`, `statuses`, plus the `spacer` token that splits left/right alignment. Unknown ids are ignored. `speed` shows the latest model output tokens per second, live while streaming and finalized from the assistant message's `usage.output`/`durationMs`; hide it with `footer.show.speed: false`. Extension statuses are always dynamic, never filtered by name, and are hidden by default; enable them with `footer.show.statuses`.

## Skills

- `pi-good-themes` documents the themes and how to customize or validate them.
- `configure-pi-good-themes` covers installing, updating, and troubleshooting this package.
- `release-pi-good-themes` walks through publishing from this monorepo.

## Development

```sh
cd pi-good-themes
node --test test/*.test.ts
```

The package lives in `pi-good-themes/` inside the monorepo. Publish it to npm with `cd pi-good-themes && npm publish`, or publish the git package branch with `scripts/publish-package.sh pi-good-themes`.

## Credits

Ported from [amp-themes](https://www.npmjs.com/package/amp-themes) (MIT, Copyright (c) 2026 Frank). See [NOTICE](./NOTICE).
