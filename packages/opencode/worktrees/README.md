# worktrees — OpenCode worktree strategy `dotfiles`

Server strategy in `@magoz/worktree-opencode`. Registers worktree strategy `dotfiles` through
`ctx.worktree.transform((editor) => editor.add(...))`; an added strategy becomes the
selected default. Every OpenCode-native worktree then gets the same checkout as Pi's
`/worktree` — fresh origin base, sibling path, provisioning — without Herdr or an
agent launch:

- TUI: `ctrl+a` move dialog → new worktree;
- web app: "new workspace";
- Vltra launcher: `worktree.create` → `session.create` (in the returned directory) →
  `session.prompt`.

Removal always goes through the Herdr-free safe retirement path.

## What runs where

The server uses its own environment with every `HERDR_*` variable removed (`withoutPaneEnv`): the server's
Herdr identity is never trusted. Subprocesses are argv only (no shell), detached process
groups, SIGTERM then a grace and group SIGKILL on interruption/timeout (`runProcess` in
`../shared/process.ts`).

The plugin is an OpenCode Effect plugin (`server.ts`; shared deps in `../package.json`): the
strategy's `create`/`remove`/`list` are Effects, so cancelling an OpenCode worktree operation
interrupts the CLI and reaps its process group. CLI output is decoded with Effect Schema;
only sanitized, reported values reach errors.

| Strategy call | Command | Bound |
| --- | --- | --- |
| `create` | `worktree checkout --json --repo <sourceDirectory> --branch <decoded> [--base <input.branch>]` | 30 min, 3 s grace |
| `remove` | ownership-marker check, `git rev-parse --git-common-dir`, then `worktree-manage plan-checkout`, then `retire-checkout --expect-plan <token>` | 5 + 15 min |
| `list` | `git -C <sourceDirectory> worktree list --porcelain -z` + ownership markers (file reads) | 30 s |

After `create` returns, OpenCode records the worktree with strategy `dotfiles` and
runs the project's `commands.start` (`bash -lc`, with `OPENCODE_WORKTREE_BASE` /
`OPENCODE_WORKTREE_PATH`) in the new directory. That is OpenCode's step, not ours.

### Environment requirements (service PATH)

Git, Bun, Node 24+, and Vercel CLI for Vercel projects. Fetch and provisioning must work
non-interactively. Worktree and provision are resolved from package dependencies.

## `create`

- **Branch**: decoded from OpenCode's `name`, which core turns into the last segment of
  the suggested directory (`path.join(<configured parent>, name)`). See encoding below.
- **Directory**: the suggested parent is **ignored**. The CLI always uses the sibling
  default `<primary-repo>-<branch-slug>` (e.g. `~/dev/repos/vltra-feat-x`) and the
  plugin returns the CLI's real path. OpenCode never creates `<parent>/<name>`.
- **Base**: OpenCode's `branch` input is a *starting ref*, passed as `--base` (used
  without fetching). Omitted → the CLI fetches origin's live default tip (fail closed).
- **Provisioning**: `worktree checkout` runs `provision env --database`, which decides:
  Vercel apps get env files, databases and the repository's `package.json`
  `provision.setup` (e.g. migrations); other repos only install dependencies (if they
  have a lockfile) and run `provision.setup`, with warnings.
  The plugin passes no `--setup`. See `../../cli/README.md`. Warnings are logged
  to the service journal as `[worktrees] <path>: <warning>`.
- **Failures** throw `Error`s built only from validated data (stage, branch, absolute
  path) of the CLI's JSON failure report. The CLI's stderr (provisioning/setup output)
  is discarded, never echoed. Preflight refusals allocate nothing; provision/setup
  failures preserve the checkout and say where it is. Run `worktree checkout` by hand
  for full diagnostics.

### Name → branch encoding (Vltra contract)

A worktree `name` cannot contain `/` usefully: core joins it into a path, and the
plugin only sees the final segment. Rules, in order:

1. **`--` separates branch segments exactly**: `feat--x` → `feat/x`,
   `fix--api--retry` → `fix/api/retry`. This is the canonical, reversible form.
2. No `--`, but a leading conventional type and `-`
   (`feat fix chore docs refactor perf test build ci style revert`): first `-` becomes
   `/`: `feat-x` → `feat/x`. (The TUI dialog slugifies `feat/x` to `feat-x` and can
   never produce `--`.)
3. Anything else gets `feat/`: `brave-cabin` (OpenCode's random slug) → `feat/brave-cabin`.

Names must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$`; `--` segments must be non-empty
and must not start or end with `-`. The CLI then checks `git check-ref-format --branch`.

**Vltra must send `name = branch.replaceAll('/', '--')`** — for branch `feat/x`, send
`name: "feat--x"`. Reference implementation: `branchToName` in `naming.ts`, which throws
for branches with no exact encoding (no `/`, a segment containing `--`, or a segment
starting/ending with `-`). Never send `/` in `name`. Never rely on rules 2–3 for an
exact branch. The branch must not already exist (the CLI refuses before allocating);
if core suffixes a colliding `name` (`feat--x-2`), the suffix becomes part of the branch.

## Ownership marker

`worktree checkout` writes `dotfiles-worktree` into the new checkout's **private git
dir** (`git rev-parse --absolute-git-dir`, i.e. `<repo>/.git/worktrees/<id>/dotfiles-worktree`)
right after `git worktree add`, before provisioning — so a checkout whose provisioning
failed is still owned and retirable. Content: `{"strategy":"dotfiles","branch":"feat/x","createdAt":"<ISO>"}`.
It is never in the working tree and `git worktree remove` deletes it with the git dir.
Only a checkout whose marker names its current branch is owned. Herdr/Pi worktrees and
plain `git worktree add` checkouts have none. The plugin finds it through the
checkout's `.git` file (`gitdir: …`); `worktree-manage` checks it authoritatively via Git.

## `remove`

- A directory without the ownership marker is **refused** before anything runs
  (`… is not a dotfiles worktree (no ownership marker)`); `worktree-manage
  plan-checkout`/`retire-checkout` refuse it too, so the CLI is safe on its own.
- `force: true` is **refused** (no `forceRequired` signal, so the TUI shows an error).
- The primary checkout is derived from the target's Git common directory, then
  `worktree-manage plan-checkout` → `retire-checkout --confirm <dir> --expect-plan <token>`:
  refuses dirty/primary/current/locked/non-canonical checkouts, cleans up with
  `provision retire` (teardown, `dev.checkout` Docker resources, leases; older provision:
  `provision db release` per lease), then `git worktree remove` (never `--force`), keeps the branch,
  writes private receipts under `~/.local/state/worktree-manager`.
- Errors include only worktree-manage's sanitized `worktree-manage: …` refusal line.
- **No agent checks.** OpenCode/Vltra must not delete a worktree that still has working
  sessions; that is the caller's responsibility.

## `list` and discovery

`git worktree list` of the source repository (bare/prunable records skipped). Only
linked checkouts carrying the marker for their current branch are `worktree` (owned by
`dotfiles`). Everything else — the primary, Herdr/Pi worktrees, plain `git worktree add`
checkouts — is reported as `root`.

Why not just omit unmarked worktrees: OpenCode's `refresh` asks **every** strategy, and
the built-in `git` strategy would claim anything we skip (its delete runs `git worktree
remove` and offers `--force` on dirty checkouts; no lease release, no plan token).
Reporting them as `root` makes core store them **unowned** (our strategy is consulted
first, so `git` never claims them): they still appear as checkouts in OpenCode, but
`worktree.remove` refuses them (no stored strategy) and nothing changes on disk. Retire
them through Herdr (`worktree-manage plan`/`retire --workspace`, `/worktrees`).
Discovery never replaces existing ownership, so rows OpenCode already stored as `git`
stay `git`.
