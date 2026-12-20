// oxlint-disable-next-line effecttsgo/node-builtin-import -- Install and restore the fixture synchronously around a server action.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Temporary fixture paths must also work outside an Effect runtime.
import * as NodePath from "node:path";

export function dispatchPolicyFixture() {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "dispatch-policy-"));
  const path = NodePath.join(dir, "state.json");
  const previous = process.env.T3CODE_DISPATCH_POLICY;
  return {
    path,
    write: (data: string) => NodeFS.writeFileSync(path, data),
    drain(threadId: string, environmentId = "test") {
      NodeFS.writeFileSync(
        path,
        JSON.stringify({
          environmentId,
          thread_aliases_version: 1,
          thread_aliases: { [threadId]: { rollover_state: "draining" } },
        }),
      );
      process.env.T3CODE_DISPATCH_POLICY = path;
    },
    close() {
      if (previous === undefined) delete process.env.T3CODE_DISPATCH_POLICY;
      else process.env.T3CODE_DISPATCH_POLICY = previous;
      NodeFS.rmSync(dir, { recursive: true });
    },
  };
}
