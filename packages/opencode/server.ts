import { executable } from "@magoz/worktree/commands"
import type { Plugin } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { setup as handoff } from "./dotfiles-tools/server.ts"
import { setup as strategy } from "./worktrees/server.ts"
import { runProcess } from "./shared/process.ts"

export default {
  id: "magoz-worktree",
  effect: (ctx) => Effect.gen(function* () {
    yield* strategy(ctx, process.env, executable)
    yield* handoff(ctx, { run: (command, args, options) => runProcess(executable(command), args, options) })
  })
} satisfies Plugin
