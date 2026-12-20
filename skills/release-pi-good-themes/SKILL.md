---
name: release-pi-good-themes
description: Use when preparing, committing, pushing, or publishing a new pi-good-themes release from the pi-packages monorepo, especially after UI, theme, README, or package file changes.
---

# Release pi-good-themes

## Overview

This package lives in the `pi-packages` monorepo and is published to its own git branch, not npm. Release only after the tests pass, the version and changelog are updated, and the single-package branch is pushed.

Repository: `arinbalyan/pi-packages`. Branch: `pkg-pi-good-themes`. Install ref: `pi install git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes`.

## Release flow

1. Inspect state from the repo root:

```bash
git status --short
git log --oneline -5
```

2. Pick the next version and update:

- `pi-good-themes/package.json`
- `pi-good-themes/CHANGELOG.md`

3. Verify behavior:

```bash
node --test pi-good-themes/test/*.test.ts
```

Confirm every test file passes before publishing.

4. Commit all intended changes (never `.orca-refs/`):

```bash
git add pi-good-themes
git commit -m "release(pi-good-themes): <version>"
```

5. Push `main`:

```bash
git push origin HEAD
```

6. Publish the package branch:

```bash
scripts/publish-package.sh pi-good-themes
```

The script refuses to run if `pi-good-themes/` has uncommitted changes, then force-pushes the package contents to `pkg-pi-good-themes`.

7. Verify the install ref resolves:

```bash
git ls-remote origin pkg-pi-good-themes
```

## Common mistakes

| Mistake | Prevention |
| --- | --- |
| Uncommitted changes | `publish-package.sh` aborts; commit first. |
| Stale branch | The script force-pushes from `git subtree split`; re-run after committing. |
| Shipping reference files | `.orca-refs/` is gitignored and reference-only; never `git add` it. |
| Forgotten changelog | Update `CHANGELOG.md` in the same commit as the version bump. |
| Failing tests | Run the full `node --test pi-good-themes/test/*.test.ts` first. |

## If publish fails

- Uncommitted changes: commit or stash them, then re-run.
- Push rejected: check remote access with `git ls-remote origin`, then retry.
- Tests failing: fix them before publishing; a broken package branch is installed directly by users.

