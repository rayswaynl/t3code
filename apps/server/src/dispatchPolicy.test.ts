import { dispatchPolicyFixture } from "./dispatchPolicyFixture.ts";
import { expect, it } from "@effect/vitest";
import { startsWork, dispatchDenial, isAgentWork } from "./dispatchPolicy.ts";

it("keeps human replies and delegated results available without trusting message text", () => {
  const agent = { createdBy: "agent", creationSource: "mcp", text: "Delegated task finished." };
  expect(isAgentWork(agent)).toBe(true);
  expect(isAgentWork({ ...agent, createdBy: "user" })).toBe(false);
  expect(isAgentWork({ ...agent, createdBy: "user", scheduledTaskId: "timer" })).toBe(true);
  const question = { ...agent, notification: { source: { kind: "delegated_task" } } };
  expect(isAgentWork(question)).toBe(true);
  expect(isAgentWork({ ...question, creationSource: "server" })).toBe(false);
  expect(isAgentWork({ ...agent, delegatedCompletion: {} })).toBe(false);
});

it("separates agent dispatch from cleanup, queries and pausing", () => {
  for (const name of [
    "delegate_task",
    "create_threads",
    "t3_thread_launch",
    "t3_thread_send",
    "t3_thread_send_attachments",
    "schedule_task",
    "run_scheduled_task_now",
  ])
    expect(startsWork(name, {})).toBe(true);
  for (const name of ["task_status", "task_cancel", "t3_thread_read", "t3_thread_interrupt"])
    expect(startsWork(name, {})).toBe(false);
  expect(startsWork("t3_workflow", { action: "resume" })).toBe(true);
  expect(startsWork("t3_workflow", { action: "withdraw" })).toBe(false);
  const pause = { scheduledTaskId: "timer", enabled: false };
  expect(startsWork("schedule_task", pause)).toBe(false);
  expect(startsWork("schedule_task", { ...pause, prompt: "edit" })).toBe(true);
});

it("rereads policy after enqueue, checks owners and rejects stale grants", () => {
  const fixture = dispatchPolicyFixture();
  try {
    const { path } = fixture;
    const queued = { threads: ["child", "parent"], issuedAt: 10, environmentId: "test" };
    const check = () => dispatchDenial(queued, path);
    expect(check()).toContain("unavailable");
    fixture.write("{");
    expect(check()).toContain("unavailable");
    const base = { environmentId: "test", thread_aliases_version: 1, thread_aliases: {} };
    fixture.write(JSON.stringify(base));
    expect(check()).toBeUndefined();
    expect(dispatchDenial({ ...queued, environmentId: "other" }, path)).toContain("unavailable");
    expect(dispatchDenial({ ...queued, requireOwner: true, taskId: "unowned" }, path)).toContain(
      "owner",
    );
    fixture.write(
      JSON.stringify({
        ...base,
        thread_aliases: { parent: { rollover_state: "draining" } },
        schedule_owners: { timer: "parent" },
      }),
    );
    expect(check()).toContain("draining");
    expect(dispatchDenial({ ...queued, threads: ["child"], taskId: "timer" }, path)).toContain(
      "draining",
    );
    expect(dispatchDenial({ ...queued, threads: ["child"] }, path)).toBeUndefined();
    fixture.write(JSON.stringify({ ...base, dispatch_not_before: { parent: 11 } }));
    expect(check()).toContain("Stale");
    expect(dispatchDenial({ ...queued, issuedAt: 11 }, path)).toBeUndefined();
  } finally {
    fixture.close();
  }
});
