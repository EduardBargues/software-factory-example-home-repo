import { test } from "node:test";
import assert from "node:assert/strict";
import { OTHER_SPELLINGS, pathsTheCheckJudges } from "../fakes/protected-paths.ts";
import { explore, reporting } from "./run-dsl.ts";

const MOST_PATHS_IN_A_REPORT = 10;

test("implement starts only on paths that the protected-paths check lets through", async (t) => {
  const judged = [...pathsTheCheckJudges(), ...OTHER_SPELLINGS];
  for (let start = 0; start < judged.length; start += MOST_PATHS_IN_A_REPORT) {
    const some = judged.slice(start, start + MOST_PATHS_IN_A_REPORT);
    const where = some.map(({ path }) => ({ path, note: "changes here" }));
    const { ticket } = await explore(t, {
      agentAnswers: () => ({ output: reporting({ where }), sessionFile: null }),
    });
    const guarded = some.flatMap(({ path, isProtected }) => (isProtected ? [`\`${path}\``] : []));
    const [comment = ""] = ticket.comments;
    const named = /it touches a protected path \((.*)\), so/.exec(comment)?.[1] ?? "";
    assert.equal(named, guarded.join(", "));
    assert.equal(ticket.labels.includes("agent:implement"), guarded.length === 0);
  }
});
