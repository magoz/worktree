import { $ } from "bun"
import assert from "node:assert/strict"
import cli from "../packages/cli/package.json"
import opencode from "../packages/opencode/package.json"
import pi from "../packages/pi/package.json"

const [action, version] = process.argv.slice(2)
assert.ok(action === "check" || action === "bump")
assert.ok(version && /^\d+\.\d+\.\d+$/.test(version), "Expected X.Y.Z")
const latest = (await $`npm view @magoz/provision@latest version --prefer-online`.text()).trim()
assert.match(latest, /^\d+\.\d+\.\d+$/)
if (action === "check") {
  for (const pkg of [cli, opencode, pi]) assert.equal(pkg.version, version)
  for (const adapter of [opencode, pi]) assert.equal(adapter.dependencies["@magoz/worktree"], version)
  assert.equal(cli.dependencies["@magoz/provision"], latest, "Run bun run bump to refresh provision")
} else {
  cli.dependencies["@magoz/provision"] = latest
  for (const adapter of [opencode, pi]) adapter.dependencies["@magoz/worktree"] = version
  for (const [dir, pkg] of Object.entries({ cli, opencode, pi })) {
    pkg.version = version
    await Bun.write(`packages/${dir}/package.json`, JSON.stringify(pkg, null, 2) + "\n")
  }
  await $`bun install`
}
