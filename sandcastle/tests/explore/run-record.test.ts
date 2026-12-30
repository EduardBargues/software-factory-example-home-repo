import { join } from "node:path";
import { testLocalRunRecord } from "../fakes/local-run-scenarios.ts";
import { DRY_RUN, explore, reporting } from "./run-dsl.ts";

testLocalRunRecord("explore", async (t, { session, sessionFile, whileItRuns }) => {
  const { run, summary, transcript, logged } = await explore(t, {
    request: DRY_RUN,
    ...(session !== undefined && { session }),
    agentAnswers: (workspace) => {
      whileItRuns?.();
      const files = { gone: join(workspace.root, "gone.jsonl"), none: null };
      return {
        output: reporting(),
        sessionFile: sessionFile ? files[sessionFile] : workspace.sessionFile,
      };
    },
  });
  return { succeeded: run.result === "explored", summary, transcript, logged };
});
