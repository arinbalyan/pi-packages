# pi-packages

A monorepo of [pi coding agent](https://pi.dev) packages. Every package can be installed on its own.

## Packages

| Package | Description | Install |
|---|---|---|
| [`pi-permission-system`](./pi-permission-system) | Codex-inspired permission modes: full access, ask every time, auto-review with pi's own model | `pi install git:github.com/arinbalyan/pi-packages@pkg-pi-permission-system` |
| [`pi-good-themes`](./pi-good-themes) | Curated dark/light themes, auto appearance switching, editor chrome, command palette, compact tool rendering, configurable footer, and pristine inline diffs | `pi install git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes` |

## How single-package installs work

Pi installs a git package from the repository root, so each package here lives on its own branch where the package files sit at the root:

```text
main                       -> monorepo source (all packages in folders)
pkg-pi-permission-system   -> contents of pi-permission-system/ at the root
pkg-pi-good-themes         -> contents of pi-good-themes/ at the root
pkg-<future package>       -> contents of <future package>/ at the root
```

The `pkg-` prefix keeps the branch name from colliding with the same-named folder on `main` (`git checkout` refuses an ambiguous path/branch name).

Install one package with its branch ref:

```sh
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-permission-system
pi install git:github.com/arinbalyan/pi-packages@pkg-pi-good-themes
```

Tags and commits work in place of the branch name too (`@<ref>`), so you can pin a version later.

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

Install instructions become `pi install git:github.com/arinbalyan/pi-packages@pkg-pi-<name>`.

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
