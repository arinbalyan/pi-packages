# pi-good-themes

Curated dark and light themes for the [pi coding agent](https://pi.dev), paired with a responsive custom footer and amp-style unified diff renderers for built-in `edit` and `write` tool calls.

## Themes

All themes live in `themes/` and appear automatically in pi's built-in `/settings` > **Theme** selector (no extra slash command is added).

| Theme | Appearance | Style |
|---|---|---|
| `midnight-slate` | dark | Deep slate with iris accent, glacier blue, seafoam green, and coral red |
| `tokyo-dusk` | dark | Indigo twilight with lavender accent, sky blue, mint teal, and peach yellow |
| `ember-noir` | dark | Warm obsidian with amber accent, copper warning, sage green, and terracotta red |
| `forest-terminal` | dark | Deep pine with emerald accent, birch yellow, fern green, and clay red |
| `daylight-paper` | light | Warm ivory paper with plum accent, cobalt links, forest green, and brick red |
| `frost-alabaster` | light | Cool alabaster with teal accent, indigo links, emerald green, and ruby red |

## Install

From GitHub (single-package branch of the monorepo):

```sh
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes
```

Or from a local checkout:

```sh
pi install ./pi-good-themes
```

Try it for one run without installing:

```sh
pi -e ./pi-good-themes
```

## Choose a theme

Open `/settings` and select **Theme**, or pass `--use-theme` for one invocation:

```sh
pi --use-theme midnight-slate
pi --use-theme daylight-paper/midnight-slate
```

Automatic light/dark switching uses pi's built-in `light/dark` setting format in `~/.pi/agent/settings.json`:

```json
{
	"theme": "daylight-paper/midnight-slate"
}
```

## What the extension renders

### Responsive footer (`ctx.ui.setFooter`)

- **Line 1:** home-abbreviated project path (`~`), current git branch, live working-tree git diff stats (`+N -M` from `git diff --numstat`, hidden cleanly outside git repos or when clean), and right-aligned `(provider) model • thinking` colored with the active theme's `thinkingOff`–`thinkingMax` tokens.
- **Line 2:** input tokens (`↑`), output tokens (`↓`), cache read (`R`), cache hit rate (`CH%`), dollar spend (`$`), a mini context usage bar, used/total context (`7.1%/1.0M`), and compaction mode (`(auto)` / `(manual)`).
- **Line 3+ (when active):** all extension statuses from `footerData.getExtensionStatuses()` rendered dynamically in the exact order pi provides (no hardcoded extension names or filtering), preserving ANSI colors and emoji verbatim and wrapping cleanly on narrow terminals instead of silently dropping statuses.

Token totals sum assistant messages, nested tool-result usage, and session `usage` entries on the active branch. Context usage comes directly from `ctx.getContextUsage()`.

### Amp-style tool diffs (`pi.registerToolRenderer`)

Overrides rendering only for the built-in `edit` and `write` tools while leaving tool execution, schemas, prompts, and unoverridden slots intact:

- `edit` shows the shortened file path, edit count, summary stats (`+N -M`) with starting line hint, aligned line-number gutters, `+/-` markers, and subtle edge-to-edge `toolSuccessBg`/`toolErrorBg` row tinting across every theme. Supports both standard unified diffs and pi's numbered edit diff format, with fallback to `args.edits` / legacy `oldText`+`newText`.
- `write` shows the shortened file path, UTF-8 byte size, and numbered `+` lines from `args.content`.
- Handles partial streaming states, errors, empty/non-diff results, and collapsed (`16` lines) vs expanded (`200` lines) views using `context.keyHint("app.tools.expand", "to expand")`.

## Skill

Includes a `pi-good-themes` skill under `skills/pi-good-themes/SKILL.md` for choosing, pairing, customizing, and validating themes through `/settings` > Theme.

## Development

Unit tests cover footer formatting, diff parsing/rendering, and strict theme schema validation:

```sh
cd pi-good-themes
node --test test/*.test.ts
```

Note: runtime/interactive testing inside pi requires running `pi` against an isolated `PI_CODING_AGENT_DIR` (for example `PI_CODING_AGENT_DIR=$(mktemp -d) pi -e ./pi-good-themes`).

The package lives in `pi-good-themes/` inside the monorepo. `scripts/publish-package.sh pi-good-themes` publishes its contents to the `pkg-pi-good-themes` branch.
