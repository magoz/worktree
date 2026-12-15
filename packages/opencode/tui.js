import { executable } from "@magoz/worktree/commands"
import { runProcess } from "./shared/process.js"
import { setupTui } from "./worktree-manager/tui.js"

export default {
  id: "magoz-worktree",
  setup: (ctx) => setupTui(ctx, {
    run: (command, args, options) => runProcess(executable(command), args, options)
  })
}
