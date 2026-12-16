# Worktree

Create, provision and retire Git worktrees. Bun workspaces, TypeScript and Effect.

| Package | Interface |
| --- | --- |
| [@magoz/worktree](packages/cli) | `worktree create`, `worktree checkout`, `worktree-manage` |
| [@magoz/worktree-opencode](packages/opencode) | Native worktree strategy, `create_worktree`, `/worktree`, `/worktrees` |
| [@magoz/worktree-pi](packages/pi) | Herdr handoff, `create_worktree`, `/worktree`, `/worktrees` |

## Install

Requires Git, Bun 1.3.9+ and Node 24+. Herdr is required for Pi handoff and
the pane-local managers. OpenCode's native strategy works without Herdr.

```sh
npm install -g @magoz/worktree
worktree checkout --repo "$PWD" --branch feat/reporting --json
```

Add `@magoz/worktree-opencode` to `plugins` in `opencode.jsonc` (OpenCode 2.5.1).
For Pi use `pi install npm:@magoz/worktree-pi`. Each adapter resolves its own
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
bun run integration     # also requires OpenCode 2.5.1
```

`verify` typechecks, tests, builds and installs all three npm tarballs together in
a temporary prefix. Integration runs the installed OpenCode plugin and CLI against
a local Git origin with a fake provision executable in the disposable installation.

The CLI uses Effect 3 (`@effect/cli`), while the adapters use Effect 4 matching
OpenCode. The process boundary carries JSON, never Effect objects.

## Releases

Dependabot checks daily for new Provision releases and proposes pin updates.
Run `bun run bump 0.1.2` with the next version, commit the manifests and lockfile,
then push the matching `v0.1.2` tag. The release workflow checks all versions and
the latest provision pin before publishing CLI first, then adapters. Configure npm
trusted publishing for `magoz/worktree`, workflow `release.yml`, on each package.
