# Changelog

## [0.1.0] - 2026-12-20

### Added
- Six original themes selectable in `/settings` > Theme: `midnight-slate`, `tokyo-dusk`, `ember-noir`, `forest-terminal` (dark) and `daylight-paper`, `frost-alabaster` (light).
- Custom responsive footer preserving provider/model, thinking effort (colored by the active theme's thinking tokens), home-abbreviated project path, git branch, live working-tree diff stats (`+N -M`), token/cache/hit-rate/cost metrics (`↑`, `↓`, `R`, `CH`, `$`), context usage bar and compaction mode, and all live extension statuses rendered dynamically in the order pi provides.
- Amp-style theme-aware unified diff renderers for built-in `edit` and `write` tools using `pi.registerToolRenderer()` without altering tool execution.
- `pi-good-themes` skill covering selecting, pairing (`light/dark`), customizing, and validating themes.
- Automated `node --test` unit tests for footer formatting, diff parsing/rendering, and theme schema validation.
