#!/usr/bin/env bash
# Publish each package in this monorepo to its own branch, with the package at
# the branch root, so it can be installed with:
#
#   pi install git:github.com/arinbalyan/pi-packages@pkg-<package-dir>
#
# The branch is prefixed with pkg- so it never collides with the same-named
# folder on main (git checkout refuses an ambiguous path/branch name).
#
# Usage:
#   scripts/publish-package.sh                 # publish every package folder
#   scripts/publish-package.sh pi-permission-system
#   scripts/publish-package.sh pi-foo pi-bar
set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"

if [[ $# -eq 0 ]]; then
	mapfile -t packages < <(find . -maxdepth 2 -mindepth 2 -name package.json -printf '%h\n' | sed 's|^\./||' | sort)
	if [[ ${#packages[@]} -eq 0 ]]; then
		echo "No package directories (pi-*/package.json) found." >&2
		exit 1
	fi
else
	packages=("$@")
fi

for pkg in "${packages[@]}"; do
	if [[ ! -f "$pkg/package.json" ]]; then
		echo "Skip $pkg: no package.json" >&2
		continue
	fi
	if [[ -n $(git status --porcelain -- "$pkg") ]]; then
		echo "Error: $pkg has uncommitted changes. Commit them first." >&2
		exit 1
	fi

	branch="pkg-$(basename "$pkg")"
	sha=$(git subtree split --prefix="$pkg")
	git branch -f "$branch" "$sha"
	git push --force origin "$branch"
	echo "Published $pkg -> branch $branch"
	echo "Install: pi install git:github.com/arinbalyan/pi-packages@$branch"
done
