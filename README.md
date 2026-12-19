# Worktree

Create, provision and retire Git worktrees. One npm package, `@magoz/worktree`, ships all three interfaces.

| Component | Interface |
| --- | --- |
| [CLI](packages/cli) | `worktree create`, `worktree checkout`, `worktree-manage` |
| [OpenCode](packages/opencode) | Native worktree strategy, `create_worktree`, `/worktree`, `/worktrees` |
| [Pi](packages/pi) | Herdr handoff, `create_worktree`, `/worktree`, `/worktrees` |

## Install

Requires Git, Bun 1.3.9+ and Node 24+. Herdr is required for Pi handoff and
the pane-local managers. OpenCode's native strategy works without Herdr.

```sh
npm install -g @magoz/worktree
worktree checkout --repo "$PWD" --branch feat/reporting --json
```

Add `@magoz/worktree` to `plugins` in `opencode.jsonc` (OpenCode 2.6.4).
For Pi use `pi install npm:@magoz/worktree`. When upgrading from 0.1, replace
`@magoz/worktree-opencode` and `@magoz/worktree-pi` rather than loading both.
Each adapter resolves its own
matching CLI, which resolves its pinned [provision](https://github.com/magoz/provision).
Global installations do not override these binaries. Configure provision credentials
as needed by the target repository.

After a provisioning failure, fix the reported cause and run `worktree retry --repo
<preserved-checkout>`. This reruns `provision env` (including repository setup)
using the primary checkout as source, without creating a branch or starting a
session. It requires the original marked branch. It does not replay custom `--setup`
commands.

## Development

```sh
bun install --frozen-lockfile
bun run verify
bun run integration     # also requires OpenCode 2.6.4
```

`verify` typechecks, tests, builds and installs the single npm tarball in
a temporary prefix. Integration runs the installed OpenCode plugin and CLI against
a local Git origin with a fake provision executable in the disposable installation.

The CLI bundles Effect 4 (`effect/cli`) for Bun. The private adapter workspaces
build into the same package, leaving host dependencies external. The process
boundary carries JSON, never Effect objects.

## Releases

Dependabot checks daily for new Provision releases and proposes pin updates.
Run `bun run bump 0.2.1` with the next version, commit the manifest and lockfile,
then push the matching `v0.2.1` tag. The release workflow checks the version and
latest Provision pin before publishing `@magoz/worktree` via npm trusted publishing.
