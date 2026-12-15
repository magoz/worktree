import { describe, expect, it, vi } from "vitest";
import {
  WorktreeActionService,
  type ManagerCommandRunner,
  ManagerActionError,
} from "./manager-actions.ts";
import type { ManagedWorktree, WorktreeManagerInventory } from "./manager-domain.ts";

function result(stdout = "{}", code = 0, stderr = "") {
  return { stdout, stderr, code, killed: false };
}

function managed(overrides: Partial<ManagedWorktree> = {}): ManagedWorktree {
  return {
    path: "/repos/repo-feat-topic",
    label: "topic",
    branch: "feat/topic",
    isDetached: false,
    isLinkedWorktree: true,
    isPrunable: false,
    isCurrent: false,
    git: { status: "clean", changedFileCount: 0, ahead: 0, behind: 0 },
    workspace: { id: "w-topic", label: "topic", focused: false, paneCount: 1, tabCount: 1 },
    agent: { paneId: "p-topic", name: "topic-pi", status: "idle", focused: false },
    agents: [{ paneId: "p-topic", name: "topic-pi", status: "idle", focused: false }],
    environment: { status: "ready", development: "ready", test: "ready", vercelLinked: true },
    databases: {
      status: "ready",
      leases: [
        { name: "default", branchName: "agent/topic-dev", expiresAt: "2026-08-20T00:00:00Z", remainingMs: 1 },
        { name: "test", branchName: "agent/topic-test", expiresAt: "2026-08-20T00:00:00Z", remainingMs: 1 },
      ],
      minimumRemainingMs: 1,
    },
    ...overrides,
  };
}

const inventory: WorktreeManagerInventory = {
  repository: { name: "repo", root: "/repos/repo", sourceCheckout: "/repos/repo" },
  worktrees: [],
};

describe("WorktreeActionService", () => {
  it("focuses existing workspaces and opens unmanaged checkouts through Herdr", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>().mockResolvedValue(result());
    const actions = new WorktreeActionService({ run });

    await actions.focus(managed());
    await actions.open(inventory, managed({ workspace: undefined, agent: undefined }));

    expect(run).toHaveBeenNthCalledWith(1, "herdr", ["workspace", "focus", "w-topic"], undefined);
    expect(run).toHaveBeenNthCalledWith(
      2,
      "herdr",
      ["worktree", "open", "--cwd", "/repos/repo", "--path", "/repos/repo-feat-topic", "--no-focus"],
      undefined,
    );
  });

  it("focuses an existing Pi or starts and verifies a new Pi before prompting it", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>(async (command, args) => {
      if (command === "herdr" && args[0] === "pane" && args[1] === "list") {
        return result(JSON.stringify({ result: { type: "pane_list", panes: [{ pane_id: "p-topic", workspace_id: "w-topic", tab_id: "t-topic" }] } }));
      }
      if (command === "herdr" && args[0] === "agent" && args[1] === "get") {
        return result(JSON.stringify({ result: { type: "agent_info", agent: { pane_id: "p-topic", workspace_id: "w-topic", name: "wt-topic-w-topic", interactive_ready: true, launch_pending: false } } }));
      }
      return result();
    });
    const actions = new WorktreeActionService({ run });

    await actions.focusOrStartPi(managed());
    await actions.focusOrStartPi(managed({ agent: undefined }), "Implement the topic");

    expect(run).toHaveBeenCalledWith("herdr", ["agent", "focus", "p-topic"], undefined);
    expect(run).toHaveBeenCalledWith(
      "herdr",
      ["agent", "start", "wt-topic-w-topic", "--kind", "pi", "--pane", "p-topic", "--timeout", "120000", "--", "--name", "topic"],
      undefined,
    );
    expect(run).toHaveBeenCalledWith("herdr", ["agent", "prompt", "p-topic", "Implement the topic"], undefined);
    expect(run).toHaveBeenCalledWith("herdr", ["workspace", "focus", "w-topic"], undefined);
  });

  it("focuses and prompts an explicitly selected Pi when a workspace has multiple agents", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>().mockResolvedValue(result());
    const actions = new WorktreeActionService({ run });
    const multiAgent = managed({
      agents: [
        { paneId: "p-topic", name: "topic-pi", status: "working", focused: true },
        { paneId: "p-review", name: "review-pi", status: "idle", focused: false },
      ],
    });

    await actions.focusOrStartPi(multiAgent, undefined, undefined, "p-review");
    await actions.prompt(multiAgent, "Review this", "p-review");

    expect(run).toHaveBeenCalledWith("herdr", ["agent", "focus", "p-review"], undefined);
    expect(run).toHaveBeenCalledWith("herdr", ["agent", "prompt", "p-review", "Review this"], undefined);
  });

  it("recovers a Herdr start timeout only when Pi is detected idle in the exact pane", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>(async (command, args) => {
      if (command === "herdr" && args[0] === "pane") {
        return result(JSON.stringify({ result: { type: "pane_list", panes: [{ pane_id: "p-topic", workspace_id: "w-topic", tab_id: "t-topic" }] } }));
      }
      if (command === "herdr" && args[0] === "agent" && args[1] === "start") {
        return result(JSON.stringify({ error: { code: "cli:agent:start:timeout" } }), 1);
      }
      if (command === "herdr" && args[0] === "agent" && args[1] === "get" && args[2] === "p-topic") {
        return result(JSON.stringify({ result: { type: "agent_info", agent: { pane_id: "p-topic", workspace_id: "w-topic", agent: "pi", agent_status: "idle" } } }));
      }
      return result();
    });
    const actions = new WorktreeActionService({ run });

    await actions.focusOrStartPi(managed({ agent: undefined }), "Continue");

    expect(run).toHaveBeenCalledWith("herdr", ["agent", "get", "p-topic"], undefined);
    expect(run).toHaveBeenCalledWith("herdr", ["agent", "prompt", "p-topic", "Continue"], undefined);
  });

  it("prompts only an existing Pi and provisions only incomplete environments", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>().mockResolvedValue(result());
    const actions = new WorktreeActionService({ run });
    const incomplete = managed({
      environment: { status: "missing", development: "missing", test: "missing", vercelLinked: false },
      databases: { status: "missing", leases: [] },
    });

    await actions.prompt(managed(), "Continue carefully");
    await actions.provision(inventory, incomplete, "3d");

    expect(run).toHaveBeenCalledWith("herdr", ["agent", "prompt", "p-topic", "Continue carefully"], undefined);
    expect(run).toHaveBeenCalledWith(
      "provision",
      ["env", "--repo", incomplete.path, "--source", "/repos/repo", "--database", "--non-interactive", "--label", "topic", "--ttl", "3d"],
      expect.objectContaining({ cwd: incomplete.path }),
    );
    await expect(actions.provision(inventory, managed(), "3d")).rejects.toThrow("already provisioned");
  });

  const cwd = inventory.repository.sourceCheckout;
  const plan = { path: managed().path, workspace: "w-topic", token: "a".repeat(64), releases: ["test", "extra"] };

  it("shows every lease renewed by the shared manager", async () => {
    const leases = [{ name: "extra", expiresAt: "2027-01-01T00:00:00Z" }];
    const run = vi.fn<ManagerCommandRunner["run"]>().mockResolvedValue(result(JSON.stringify({ status: "renewed", leases })));
    expect(await new WorktreeActionService({ run }).renewDatabases(cwd, managed(), "7d")).toEqual(leases);
    expect(run).toHaveBeenCalledExactlyOnceWith("worktree-manage", ["renew", "--cwd", cwd, "--path", plan.path, "--workspace", plan.workspace, "--ttl", "7d"], undefined);
  });

  it("refuses unsafe targets before planning", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>();
    const actions = new WorktreeActionService({ run });
    await expect(actions.plan(cwd, managed({ isCurrent: true }))).rejects.toThrow("current worktree");
    await expect(actions.plan(cwd, managed({ isLinkedWorktree: false }))).rejects.toThrow("primary checkout");
    await expect(actions.plan(cwd, managed({
      agents: [
        { paneId: "p-idle", status: "idle", focused: false },
        { paneId: "p-working", status: "working", focused: false },
      ],
    }))).rejects.toThrow("Pi is working");
    await expect(actions.plan(cwd, managed({ git: { status: "dirty", changedFileCount: 1 } }))).rejects.toThrow("uncommitted changes");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects another workspace's plan", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>().mockResolvedValue(result(JSON.stringify({ ...plan, workspace: "other" })));
    await expect(new WorktreeActionService({ run }).plan(cwd, managed())).rejects.toThrow("target changed");
  });

  it("passes the confirmed plan and fresh leases through without retrying a failed retirement", async () => {
    const run = vi.fn<ManagerCommandRunner["run"]>().mockResolvedValueOnce(result(JSON.stringify(plan)))
      .mockResolvedValueOnce(result("", 2, "identity plan changed"));
    const actions = new WorktreeActionService({ run });
    const target = managed({ databases: { status: "missing", leases: [] } });
    const confirmed = await actions.plan(cwd, target);
    await expect(actions.retire(cwd, target, confirmed, false)).rejects.toThrow("identity plan changed");
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith("worktree-manage", ["retire", "--cwd", cwd, "--path", plan.path, "--workspace", plan.workspace,
      "--confirm", plan.path, "--expect-plan", plan.token, "--expect-releases", "test,extra"], undefined);
  });
});
