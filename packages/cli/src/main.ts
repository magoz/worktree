#!/usr/bin/env bun
import { version } from "../package.json"
import { CliError, CliOutput, Command, Flag } from "effect/cli"
import { BunServices, BunRuntime } from "@effect/platform-bun"
import { Cause, Console, Effect, Layer, Option } from "effect"
import { checkoutEnvironment, retryProvisioning } from "./checkout"
import { WorktreeError, checkoutFailureReport } from "./domain"
import { createEnvironment } from "./lifecycle"
import { Process, ProcessLive } from "./process"

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional)

/** --json: keep stdout for the single result; progress and child stdout go to stderr. */
const toStderr = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const service = yield* Process
    return yield* Console.consoleWith((console) => effect.pipe(
      Effect.provideService(Console.Console, { ...console, log: console.error }),
      Effect.provideService(Process, {
        ...service,
        inherit: (command, args, options) => service.inherit(command, args, {
          ...options,
          stdoutToStderr: true
        })
      })
    ))
  })

const repoOption = Flag.String("repo").pipe(
  Flag.withDescription("source Git checkout (default: current directory)"),
  Flag.withDefault(".")
)
const baseOption = optionalText(
  "base",
  "explicit base override, used without fetching (default: freshly fetched origin HEAD)"
)
const jsonOption = Flag.Boolean("json").pipe(
  Flag.withDefault(false),
  Flag.withDescription("emit a JSON success result; send progress and child output to stderr")
)
const ttlOption = Flag.String("ttl").pipe(
  Flag.withDescription("sandbox database lifetime (default: 7d)"),
  Flag.withDefault("7d")
)
const setupOption = Flag.String("setup").pipe(
  Flag.withDescription("repository setup command run after provisioning; repeatable"),
  Flag.atLeast(0)
)

const create = Command.make(
  "create",
  {
    repo: repoOption,
    branch: Flag.String("branch").pipe(
      Flag.withDescription("new or existing local branch to check out")
    ),
    base: baseOption,
    path: optionalText("path", "explicit worktree checkout path"),
    label: optionalText("label", "Herdr workspace/database label (also the Pi session name)"),
    agent: Flag.Literals("agent", ["pi", "opencode"] as const).pipe(
      Flag.withDescription("destination agent harness (default: pi)"),
      Flag.withDefault("pi")
    ),
    json: jsonOption,
    ttl: ttlOption,
    prompt: optionalText("prompt", "kickoff prompt sent to the new agent session"),
    setup: setupOption
  },
  ({ agent, base, branch, json, label, path, prompt, repo, setup, ttl }) =>
    Effect.gen(function* () {
      const creation = createEnvironment({
        agent,
        repo,
        branch,
        ttl,
        setupCommands: setup,
        ...(Option.isSome(base) ? { base: base.value } : {}),
        ...(Option.isSome(path) ? { path: path.value } : {}),
        ...(Option.isSome(label) ? { label: label.value } : {}),
        ...(Option.isSome(prompt) ? { prompt: prompt.value } : {})
      })
      const created = yield* (json ? toStderr(creation) : creation)

      if (json) {
        yield* Console.log(JSON.stringify(created))
        return
      }
      yield* Console.log("")
      yield* Console.log("worktree: ready")
      yield* Console.log(`  branch:     ${created.branch}`)
      yield* Console.log(`  base:       ${created.base}`)
      yield* Console.log(`  path:       ${created.path}`)
      yield* Console.log(`  workspace:  ${created.workspaceId}`)
      yield* Console.log(created.agentKind === "pi"
        ? `  pi agent:   ${created.agentName}`
        : `  opencode agent: ${created.agentName}`)
      if (created.warnings.length > 0) {
        yield* Console.log(`  warnings:   ${created.warnings.length}`)
      }
    })
)

const checkout = Command.make(
  "checkout",
  {
    repo: repoOption,
    branch: Flag.String("branch").pipe(
      Flag.withDescription("new local branch to create (an existing branch is refused)")
    ),
    base: baseOption,
    path: optionalText("path", "explicit checkout path (default: <primary-repo>-<branch-slug> sibling)"),
    label: optionalText("label", "sandbox database label (default: branch)"),
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("emit one JSON result on stdout (success object, or a failure report with a nonzero exit)")
    ),
    ttl: ttlOption,
    setup: setupOption
  },
  ({ base, branch, json, label, path, repo, setup, ttl }) =>
    Effect.gen(function* () {
      const checkingOut = checkoutEnvironment({
        repo,
        branch,
        ttl,
        setupCommands: setup,
        ...(Option.isSome(base) ? { base: base.value } : {}),
        ...(Option.isSome(path) ? { path: path.value } : {}),
        ...(Option.isSome(label) ? { label: label.value } : {})
      })
      const created = yield* (json ? toStderr(checkingOut) : checkingOut).pipe(
        Effect.catchTag("CheckoutError", (error) =>
          // Outside the stderr redirection: report what exists as data on stdout;
          // the human diagnostic stays on stderr.
          (json ? Console.log(JSON.stringify(checkoutFailureReport(error))) : Effect.void).pipe(
            Effect.andThen(Effect.fail(new WorktreeError({ message: error.message })))
          ))
      )

      if (json) {
        yield* Console.log(JSON.stringify(created))
        return
      }
      yield* Console.log("")
      yield* Console.log("worktree: checkout ready")
      yield* Console.log(`  branch:     ${created.branch}`)
      yield* Console.log(`  base:       ${created.base}`)
      yield* Console.log(`  path:       ${created.path}`)
      if (created.warnings.length > 0) {
        yield* Console.log(`  warnings:   ${created.warnings.length}`)
      }
    })
).pipe(
  Command.withDescription(
    "Create and provision a sibling Git worktree without Herdr or an agent (OpenCode/Vltra strategy)."
  )
)

const retry = Command.make("retry", { repo: Flag.String("repo"), ttl: ttlOption },
  ({ repo, ttl }) => retryProvisioning(repo, ttl)
).pipe(Command.withDescription("Resume provision env in a preserved OpenCode checkout, using the primary repository as source."))

const root = Command.make("worktree", {}, () =>
  Console.log("worktree: run with --help to see available commands")
).pipe(
  Command.withDescription(
    "Create a provisioned Herdr Git worktree and launch Pi (default) or OpenCode.\n\n" +
      "Documentation: https://github.com/magoz/worktree"
  ),
  Command.withSubcommands([create, checkout, retry])
)

const cli = Command.run(root, { version })
// Keep stdout machine-readable on invalid invocations, including before --json is parsed.
const output = CliOutput.layerPresenter({
  present(event) {
    if (event._tag === "Version") return Console.log(event.version)
    if (event._tag === "InvalidInvocation") {
      return Console.consoleWith(console => CliOutput.defaultPresenter.present(event).pipe(
        Effect.provideService(Console.Console, { ...console, log: console.error })
      ))
    }
    return CliOutput.defaultPresenter.present(event)
  }
})
const MainLayer = Layer.mergeAll(BunServices.layer, ProcessLive, output)

cli.pipe(
  Effect.catchTags({
    WorktreeError: (error) => failWith(error.message),
    ProcessError: (error) => failWith(error.message)
  }),
  Effect.catchIf(CliError.isCliError, error =>
    error instanceof CliError.ShowHelp && error.errors.length === 0
      ? Effect.void
      : Effect.sync(() => { process.exitCode = 2 })
  ),
  Effect.catchCause((cause) => failWith(Cause.pretty(cause))),
  Effect.provide(MainLayer),
  BunRuntime.runMain
)

function failWith(message: string) {
  return Console.error(`worktree: ${message}`).pipe(
    Effect.andThen(
      Effect.sync(() => {
        process.exitCode = 2
      })
    )
  )
}
