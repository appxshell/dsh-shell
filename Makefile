.PHONY: check fix hooks

# Read-only: checks the formatting of Markdown and JSON.
check:
	bun fmt --check

# Rewrites files: formats Markdown and JSON.
fix:
	bun fmt

# Formats staged files on every commit, once per clone.
hooks:
	git config core.hooksPath .githooks
