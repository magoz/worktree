import { mock } from "bun:test"
// Subprocess fixtures supply isolated Git, Herdr and provision executables on PATH.
mock.module("../src/commands.js", () => ({ executable: (name: string) => name }))
