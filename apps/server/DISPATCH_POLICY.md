# Thread rollover enforcement

Set the server process variable `T3CODE_DISPATCH_POLICY` to an absolute path to a local UTF-8 JSON file. Leave it unset for stock behavior. Keep the file small, writable only by the coordinator, and publish updates by atomic replacement. The server reads it synchronously at each decision. Never store secrets in this file.

```json
{
  "environmentId": "environment:example",
  "thread_aliases_version": 1,
  "thread_aliases": {
    "old-thread": { "rollover_state": "draining" }
  },
  "dispatch_not_before": { "reopened-thread": 1800000000000 },
  "schedule_owners": { "existing-unbound-task": "old-thread" }
}
```

Use the server's environment ID. The MCP entry point checks it against the authenticated session. Each server needs its own snapshot. A missing or unreadable configured file blocks new dispatch. A draining entry denies new work regardless of feedback scope. An absent thread entry permits work. Successor aliases never redirect jobs.

The optional cutoffs are Unix milliseconds. When reopening an ID, retain a cutoff for that ID to reject earlier MCP sessions, queue requests and timers. Use a fresh thread ID where possible. Bound schedules use their thread plus any explicit owner. Agent schedules without a bound thread need an owner in the map. Bind new agent timers to the current thread. Recreate stale timers under the new owner.

The server checks MCP handoffs before forwarding, new delegation and message commands under the thread lock, queue selection, scheduled execution and provider turn startup. Pausing, cancellation, status queries, direct user replies and recorded delegated results remain available. A stale queued item stays held. A denial after queue selection follows the normal provider startup failure path.

## Limits

Snapshot publication and database commits are separate operations. A rollover does not recall accepted provider work or remotely forwarded requests. A read immediately before launch narrows the race but cannot make an external writer and provider startup atomic. Cutoffs require the coordinator to publish them. Work launched outside T3, including provider-internal agents, is outside this guard.

## Verification

Run the following from the server package with workspace dependencies installed.

```sh
vp test run src/dispatchPolicy.test.ts src/mcp/McpToolAccess.test.ts src/mcp/OrchestratorMcpToolkit.integration.test.ts src/orchestration-v2/runtimeLayer.test.ts src/orchestration-v2/runExecutionRouting.test.ts src/scheduledTasks/ScheduledTaskService.test.ts src/scheduledTasks/ScheduledTaskService.schedule.test.ts src/scheduledTasks/ScheduledTaskService.webhook.test.ts --maxWorkers=2
```
