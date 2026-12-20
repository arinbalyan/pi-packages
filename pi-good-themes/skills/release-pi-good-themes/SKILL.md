---
name: release-pi-good-themes
description: Use when preparing, committing, pushing, or publishing a new pi-good-themes release from the pi-packages monorepo, especially after UI, theme, README, or package file changes.
---

# Release pi-good-themes

## Overview

This package lives in the `pi-packages` monorepo and is published to npm as `@arinbalyan/pi-good-themes`. Release only after the tests pass, the version and changelog are updated, and the package is committed.

Repository: `arinbalyan/pi-packages`. npm package: `@arinbalyan/pi-good-themes`. Install ref: `pi install npm:@arinbalyan/pi-good-themes`. A legacy git branch `pkg-pi-good-themes` can also be published.

## Release flow

1. Inspect state from the repo root:

```bash
git status --short
git log --oneline -5
```

2. Pick the next version and update:

- `pi-good-themes/package.json`
- `pi-good-themes/CHANGELOG.md`

3. Verify behavior and tarball contents:

```bash
node --test pi-good-themes/test/*.test.ts
(cd pi-good-themes && npm pack --dry-run)
```

Confirm every test file passes and only intended files are packed before publishing.

4. Commit all intended changes (never `.orca-refs/`):

```bash
git add pi-good-themes
git commit -m "release(pi-good-themes): <version>"
```

5. Push `main`:

```bash
git push origin HEAD
```

6. Publish to npm:

```bash
(cd pi-good-themes && npm publish)
```

`publishConfig.access` is `public` in `package.json`, so scoped `@arinbalyan/pi-good-themes` publishes publicly.

7. Verify the npm version resolves:

```bash
npm view @arinbalyan/pi-good-themes version
```

For the legacy git branch install, also run `scripts/publish-package.sh pi-good-themes` and verify with `git ls-remote origin pkg-pi-good-themes`.

## Common mistakes

| Mistake | Prevention |
| --- | --- |
| Uncommitted changes | Commit first; npm also packs working-tree files. |
| Stale package | Bump the npm version and publish again; npm rejects duplicate versions. |
| Shipping reference files | `.orca-refs/` is gitignored and reference-only; never `git add` it. |
| Forgotten changelog | Update `CHANGELOG.md` in the same commit as the version bump. |
| Failing tests | Run the full `node --test pi-good-themes/test/*.test.ts` first. |

## If publish fails

- Uncommitted changes: commit or stash them, then re-run.
- Push rejected: check remote access with `git ls-remote origin`, then retry.
- Tests failing: fix them before publishing; a broken package branch is installed directly by users.

