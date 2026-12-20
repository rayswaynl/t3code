// oxlint-disable-next-line effecttsgo/node-builtin-import -- Keep the local snapshot read synchronous with the final provider launch decision.
import * as NodeFS from "node:fs";

export function dispatchPolicyPath() {
  return process.env.T3CODE_DISPATCH_POLICY;
}

const dispatchTools = new Set([
  "delegate_task",
  "create_threads",
  "t3_thread_launch",
  "t3_thread_send",
  "t3_thread_send_attachments",
  "run_scheduled_task_now",
]);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function startsWork(name: string, params: unknown): boolean {
  if (dispatchTools.has(name)) return true;
  const args = record(params) ? params : {};
  if (name === "schedule_task") {
    return !(
      typeof args.scheduledTaskId === "string" &&
      args.enabled === false &&
      Object.keys(args).every(
        (key) =>
          ["scheduledTaskId", "enabled", "environmentId"].includes(key) || args[key] === undefined,
      )
    );
  }
  if (name === "t3_workflow") return ["start", "resume", "signal"].includes(String(args.action));
  if (name === "t3_queue") return ["edit", "promote_to_steer"].includes(String(args.action));
  if (name === "t3_thread_transfer") return ["fork", "merge_back"].includes(String(args.action));
  return false;
}

// Only server-recorded result metadata exempts a delegated completion or question.
export function isAgentWork(message: {
  readonly createdBy: string;
  readonly creationSource: string;
  readonly scheduledTaskId?: string | undefined;
  readonly delegatedCompletion?: unknown;
  readonly notification?: { readonly source: { readonly kind: string } } | undefined;
}): boolean {
  return (
    message.scheduledTaskId !== undefined ||
    (message.createdBy === "agent" &&
      message.delegatedCompletion === undefined &&
      !(
        message.creationSource === "server" &&
        message.notification?.source.kind === "delegated_task"
      ))
  );
}

interface Dispatch {
  readonly threads: readonly (string | null | undefined)[];
  readonly environmentId?: string | undefined;
  readonly issuedAt: number;
  readonly taskId?: string | undefined;
  readonly requireOwner?: boolean;
}

const unavailable = "Dispatch policy unavailable or invalid. New work is paused.";

// Reopen the server-owned snapshot on each decision, including after a queue wait.
// Never derive authority from prompt text, client arguments or a successor alias.
export function dispatchDenial(input: Dispatch, path = dispatchPolicyPath()): string | undefined {
  if (path === undefined) return;
  try {
    const policy: unknown = JSON.parse(NodeFS.readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
    if (
      !record(policy) ||
      policy.thread_aliases_version !== 1 ||
      !record(policy.thread_aliases) ||
      typeof policy.environmentId !== "string" ||
      !policy.environmentId ||
      (input.environmentId !== undefined && policy.environmentId !== input.environmentId)
    )
      return unavailable;
    const owners = policy.schedule_owners === undefined ? {} : policy.schedule_owners;
    const cutoffs = policy.dispatch_not_before === undefined ? {} : policy.dispatch_not_before;
    if (!record(owners) || !record(cutoffs) || !Number.isFinite(input.issuedAt)) return unavailable;
    const owner = input.taskId === undefined ? undefined : owners[input.taskId];
    if (owner !== undefined && (typeof owner !== "string" || !owner)) return unavailable;
    if (input.requireOwner && !owner) return "Unbound agent schedule needs a dispatch owner.";
    for (const id of [...input.threads, owner]) {
      if (!id) continue;
      const alias = policy.thread_aliases[id];
      if (alias !== undefined) {
        if (!record(alias)) return unavailable;
        if (alias.rollover_state === "draining") return "Thread is draining. New work is paused.";
        if (alias.rollover_state !== "active") return unavailable;
      }
      const cutoff = cutoffs[id];
      if (cutoff !== undefined) {
        if (typeof cutoff !== "number" || !Number.isSafeInteger(cutoff) || cutoff < 0)
          return unavailable;
        if (input.issuedAt < cutoff) return "Stale dispatch from a previous thread generation.";
      }
    }
  } catch {
    return unavailable;
  }
}
