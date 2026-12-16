import { $ } from "bun"
import assert from "node:assert/strict"
import cli from "../packages/cli/package.json"

const [action, version] = process.argv.slice(2)
assert.ok(action === "check" || action === "bump")
assert.ok(version && /^\d+\.\d+\.\d+$/.test(version), "Expected X.Y.Z")
const latest = (await $`npm view @magoz/provision@latest version --prefer-online`.text()).trim()
assert.match(latest, /^\d+\.\d+\.\d+$/)
if (action === "check") {
  assert.equal(cli.version, version)
  assert.equal(cli.dependencies["@magoz/provision"], latest, "Run bun run bump to refresh provision")
} else {
  cli.dependencies["@magoz/provision"] = latest
  cli.version = version
  await Bun.write("packages/cli/package.json", JSON.stringify(cli, null, 2) + "\n")
  await $`bun install`
}
