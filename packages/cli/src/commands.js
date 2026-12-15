import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

// Resolve from the CLI installation, even when a host bundles its plugin.
const require = createRequire(import.meta.url)
export function executable(name) {
  switch (name) {
    case "worktree": return fileURLToPath(new URL("../dist/main.js", import.meta.url))
    case "worktree-manage": return fileURLToPath(new URL("../dist/manage-main.js", import.meta.url))
    case "provision": return require.resolve("@magoz/provision/dist/cli.js")
    default: return name
  }
}
