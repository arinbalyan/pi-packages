# pi-packages

A monorepo of [pi coding agent](https://pi.dev) packages. Every package can be installed on its own.

## Packages

| Package | Description | Install |
|---|---|---|
| [`@arinbalyan/pi-permission-system`](./pi-permission-system) | Codex-inspired permission modes: full access, ask every time, auto-review with pi's own model | `pi install npm:@arinbalyan/pi-permission-system` |
| [`@arinbalyan/pi-good-themes`](./pi-good-themes) | Curated dark/light themes, auto appearance switching, editor chrome, command palette, compact tool rendering, configurable footer, and pristine inline diffs | `pi install npm:@arinbalyan/pi-good-themes`       |

## Install

Each package is published separately to npm under the `@arinbalyan` scope:

```sh
pi install npm:@arinbalyan/pi-permission-system
pi install npm:@arinbalyan/pi-good-themes
```

Because these are distinct npm package names, both can be installed together. The legacy git single-package branches are also available:

```sh
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-permission-system
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes
```

Pi identifies git packages by repository URL without the ref, so two branches from this same repository cannot be installed at the same time; use the npm packages (or choose one git branch) if you want both.

## Git package branches

For git installs, each package lives on its own branch where the package files sit at the root:

```text
main                       -> monorepo source (all packages in folders)
pkg-pi-permission-system   -> contents of pi-permission-system/ at the root
pkg-pi-good-themes         -> contents of pi-good-themes/ at the root
pkg-<future package>       -> contents of <future package>/ at the root
```

The `pkg-` prefix keeps the branch name from colliding with the same-named folder on `main` (`git checkout` refuses an ambiguous path/branch name). Tags and commits work in place of the branch name too (`@<ref>`).

## Adding a package

1. Create `pi-<name>/` with its own `package.json` (include `"keywords": ["pi-package"]`, a scoped `name`, a `version`, and a `pi` manifest or conventional `extensions/`, `skills/`, `prompts/`, `themes/` folders).
2. Commit and push to `main`. The npm workflow picks up changed and newly added packages automatically.
3. Optionally publish its git branch:

```sh
scripts/publish-package.sh pi-<name>
```

With no arguments the script publishes every package folder that has a `package.json`:

```sh
scripts/publish-package.sh
```

## Automatic npm publishing

Pushing to `main` runs [`.github/workflows/publish-npm.yml`](./.github/workflows/publish-npm.yml):

1. Finds top-level folders with a `package.json` whose files changed in the push.
2. Runs `npm test --if-present` in each changed package.
3. Skips any package whose `package.json` version is already published on npm.
4. Publishes new versions with provenance using the `NPM_TOKEN` repository secret (or npm trusted publishing via OIDC if `NPM_TOKEN` is not set).

Rules:

- Bump `version` in the package's `package.json` before pushing; otherwise the workflow tests it and skips publishing.
- New top-level package folders are detected automatically once their `package.json` has a scoped `name` and `version`.
- The `NPM_TOKEN` secret must be a granular npm token with publish access and 2FA bypass enabled.
- Run a publish manually with **Actions → Publish npm packages → Run workflow**.

## Development

Each package has its own tests:

```sh
cd pi-permission-system && node --test test/*.test.ts
cd pi-good-themes && node --test test/*.test.ts
```

Try a package locally without publishing a branch:

```sh
pi -e ./pi-permission-system
pi -e ./pi-good-themes
```
