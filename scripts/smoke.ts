import { $ } from "bun"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createRequire } from "node:module"
import cli from "../packages/cli/package.json"

const dir = await mkdtemp(join(tmpdir(), "worktree-pack-"))
try {
  const archives = []
  for (const pkg of ["cli", "opencode", "pi"]) {
    const file = await $`npm pack --silent --pack-destination ${dir}`.cwd(`packages/${pkg}`).text()
    archives.push(join(dir, file.trim()))
  }
  await $`npm install --no-audit --no-fund --ignore-scripts --prefix ${dir} ${archives}`
  const require = createRequire(join(dir, "check.js"))
  const { executable } = require("@magoz/worktree/commands")
  const bin = join(dir, "node_modules/.bin")
  assert.equal((await $`${bin}/worktree --version`.text()).trim(), cli.version)
  assert.match(await $`${bin}/worktree-manage --help`.text(), /plan-checkout/)
  for (const name of ["worktree", "worktree-manage", "provision"]) {
    assert.ok(executable(name).startsWith(`${dir}/node_modules/`))
  }
  assert.equal((await $`${executable("provision")} --version`.text()).trim(), `provision v${cli.dependencies["@magoz/provision"]}`)
  const server = await import(require.resolve("@magoz/worktree-opencode"))
  const tui = await import(require.resolve("@magoz/worktree-opencode/tui"))
  assert.equal(typeof server.default.effect, "function")
  assert.equal(typeof tui.default.setup, "function")
  const pi = await import(require.resolve("@magoz/worktree-pi/dist/index.js"))
  const commands: string[] = []
  pi.default({
    registerCommand: (name: string) => commands.push(name),
    registerTool: ({ name }: { name: string }) => commands.push(name)
  })
  assert.deepEqual(commands, ["worktree", "worktrees", "create_worktree"])
  if (process.argv.includes("--integration")) {
    await $`node packages/opencode/worktrees/test/integration.mjs ${dir}/node_modules/@magoz/worktree-opencode`
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
