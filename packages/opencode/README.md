# @magoz/worktree-opencode

Add `"@magoz/worktree-opencode"` to `plugins` in `opencode.jsonc`. One entry loads
the server and terminal components. Requires Bun, Node 24+, Git and OpenCode 2.5.1.

- [Native creation and retirement](worktrees) — preserves the `dotfiles` strategy ID and existing ownership markers.
- [Task handoff](dotfiles-tools) — `create_worktree` and `/worktree`, without Herdr.
- [Pane-local manager](worktree-manager) — `/worktrees` inside Herdr.
