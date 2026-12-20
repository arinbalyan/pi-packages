# Changelog

## [0.2.6] - 2026-12-20

### Fixed
- Diff rows keep their background across the full tool-card width, including trailing padding and truncation ellipses, instead of leaving dark gaps at the right edge.

## [0.2.5] - 2026-12-20

### Added
- Live model output speed (`tok/s`) in the footer and rounded prompt border, left of the provider name. Updates while streaming and settles to the final assistant `usage.output`/`durationMs`; configurable via `footer.show.speed` and `footer.colors.speed`.

## [0.2.4] - 2026-12-20

### Fixed
- Bash tool headers now wrap long commands to the available width and show the entire multiline command instead of truncating to the first line plus `… (+N lines)`.

## [0.2.3] - 2026-12-20

### Changed
- The two-line footer is now hidden by default (`footer.enabled: false`); its session info is rendered on the rounded editor border instead.

### Fixed
- Editor border top/bottom corners now show the footer info: cwd/branch/diff and cost/model/thinking/context on top, working status plus tokens/cache/context/compaction on the bottom.
- Bash tool headers flatten multiline commands to one line (`first line … (+N lines)`), fixing the leaked `p=Pa` fragment and truncated green header background.

## [0.2.2] - 2026-12-20

### Fixed
- Restored the rounded editor chrome, cost/model/thinking/context info, working status, cwd/branch, and `/` command palette as enabled by default. Extension statuses remain hidden by default.

## [0.2.1] - 2026-12-20

### Changed
- Editor chrome and the command palette are now disabled by default, keeping pi's built-in prompt clean. Enable with `editor.enabled: true`.
- Extension statuses are hidden from the footer by default (`footer.show.statuses: false`). Enable them in config if desired.

### Fixed
- Disabling editor chrome now leaves pi's built-in working row and working messages untouched.

## [0.2.0] - 2026-12-20

### Added
- Ported the complete amp-themes UI suite (MIT, Copyright (c) 2026 Frank) under neutral `pi-good-themes` naming. See `NOTICE` for attribution.
- `good-dark` and `good-light` themes with automatic appearance switching. The extension manages only those two themes, never overrides an explicitly chosen theme, and follows `PI_GOOD_THEMES_APPEARANCE=dark|light` when set.
- Rounded editor chrome with session cost top-left, `model · thinking · context%` top-right, and working status plus `cwd (branch)` on the bottom border, including live Waiting/Thinking/Streaming/Using tools states.
- Command palette overlay (opened with `/`) with built-in and discovered commands, fuzzy filtering, paging, and insert/submit actions.
- Compact user message styling with thinking-level color sync.
- Self-authored tool renderers for `read`, `grep`, `find`, `ls`, `bash`, `edit`, and `write`: compact headers, collapsed previews with expand hints, a bash live spinner and elapsed time, and per-tool truncation notices.
- JSON configuration at `<agent-dir>/pi-good-themes.json` covering appearance, editor, user messages, tool previews, footer, and diff options. Missing, malformed, or wrongly typed values fall back to defaults.

### Changed
- Footer layout is now configurable: `full`/`compact`/`minimal` presets or explicit segment lines with a `spacer`, per-segment toggles, custom separators, context bar glyphs, compaction labels, and theme-token color overrides. The default matches the previous three-line look.
- Diff rendering pairs related removed/added lines and emphasises word-level changes, with full-width tinted rows, selectable gutter styles, optional line numbers, and configurable row backgrounds and limits.
- `edit`/`write` results now share the enhanced diff engine and read their collapse limits from configuration.

### Fixed
- Extension statuses in the footer remain dynamic and are never filtered or hardcoded by name.
