# pi-packages

A monorepo of [pi coding agent](https://pi.dev) packages. Every package can be installed on its own.

## Packages

| Package | Description | Install |
|---|---|---|
| [`@arinbalyan/pi-permission-system`](./pi-permission-system) | Codex-inspired permission modes: full access, ask every time, auto-review with pi's own model | `pi install npm:@arinbalyan/pi-permission-system` |
| [`@arinbalyan/pi-good-themes`](./pi-good-themes) | Curated dark/light themes, auto appearance switching, editor chrome, command palette, compact tool rendering, configurable footer, and pristine inline diffs | `pi install npm:@arinbalyan/pi-good-themes` |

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

1. Create `pi-<name>/` with its own `package.json` (include `"keywords": ["pi-package"]` and a `pi` manifest or conventional `extensions/`, `skills/`, `prompts/`, `themes/` folders).
2. Commit it on `main`.
3. Publish its branch:

```sh
scripts/publish-package.sh pi-<name>
```

With no arguments the script publishes every package folder that has a `package.json`:

```sh
scripts/publish-package.sh
```

Publish the npm package with `cd pi-<name> && npm publish` (uses `publishConfig.access: "public"`), and optionally publish the git branch with `scripts/publish-package.sh pi-<name>`.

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
