import { $ } from "bun"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createRequire } from "node:module"
import cli from "../packages/cli/package.json"
import piPackage from "../packages/pi/package.json"

const dir = await mkdtemp(join(tmpdir(), "worktree-pack-"))
try {
  const file = await $`npm pack --silent --pack-destination ${dir}`.cwd("packages/cli").text()
  // Simulate Pi's host dependencies and an unrelated Effect version already installed.
  const peers = Object.entries(piPackage.dependencies)
    .filter(([name]) => Object.hasOwn(cli.peerDependencies, name))
    .map(([name, version]) => `${name}@${version}`)
  await $`npm install --no-audit --no-fund --ignore-scripts --prefix ${dir} ${join(dir, file.trim())} ${peers} effect@4.1.0`
  const require = createRequire(join(dir, "check.js"))
  const { executable } = require("@magoz/worktree/commands")
  const bin = join(dir, "node_modules/.bin")
  assert.equal((await $`${bin}/worktree --version`.text()).trim(), cli.version)
  assert.match(await $`${bin}/worktree-manage --help`.text(), /plan-checkout/)
  for (const name of ["worktree", "worktree-manage", "provision"]) {
    assert.ok(executable(name).startsWith(`${dir}/node_modules/`))
  }
  assert.equal((await $`${executable("provision")} --version`.text()).trim(), `provision v${cli.dependencies["@magoz/provision"]}`)
  // Exercise the real Provision executable before the integration fixture replaces it.
  // A local Cloudflare project with no provider resources only runs its declared setup.
  const repo = join(dir, "project")
  const origin = join(dir, "origin.git")
  await $`git init -q -b main ${repo}`
  await Bun.write(join(repo, "package.json"), JSON.stringify({
    provision: { platform: "cloudflare", setup: ["echo ready > provision-ready"] }
  }))
  await Bun.write(join(repo, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": {} } }))
  await $`git -C ${repo} add package.json package-lock.json`
  await $`git -C ${repo} -c user.name=Smoke -c user.email=smoke@example.invalid -c commit.gpgSign=false commit -qm initial`
  await $`git clone -q --bare ${repo} ${origin}`
  await $`git -C ${repo} remote add origin ${origin}`
  const result = await $`${bin}/worktree checkout --repo ${repo} --branch feat/smoke --json`.text()
  const checkout: unknown = JSON.parse(result)
  assert.ok(checkout && typeof checkout === "object" && "branch" in checkout)
  assert.equal(checkout.branch, "feat/smoke")
  assert.equal((await readFile(join(dir, "project-feat-smoke/provision-ready"), "utf8")).trim(), "ready")
  const server = await import(require.resolve("@magoz/worktree/server"))
  const tui = await import(require.resolve("@magoz/worktree/tui"))
  assert.equal(typeof server.default.effect, "function")
  assert.equal(typeof tui.default.setup, "function")
  const piPath = require.resolve("@magoz/worktree/pi")
  assert.equal(piPath, join(dir, "node_modules/@magoz/worktree", cli.pi.extensions[0]))
  const pi = await import(piPath)
  const commands: string[] = []
  pi.default({
    registerCommand: (name: string) => commands.push(name),
    registerTool: ({ name }: { name: string }) => commands.push(name)
  })
  assert.deepEqual(commands, ["worktree", "worktrees", "create_worktree"])
  if (process.argv.includes("--integration")) {
    await $`node packages/opencode/worktrees/test/integration.mjs ${dir}/node_modules/@magoz/worktree`
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
