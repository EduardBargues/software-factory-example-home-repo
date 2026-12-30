import { testUnsafeTexts } from "../fakes/unsafe-texts.ts";
import { DRY_RUN, HOME, explore, reporting } from "./run-dsl.ts";

testUnsafeTexts(
  async (t, textFor) => {
    const { run } = await explore(t, {
      request: DRY_RUN,
      agentAnswers: ({ root }) => ({
        output: reporting({ request: textFor({ checkout: root, home: HOME }) }),
        sessionFile: null,
      }),
    });
    return { isRefused: run.result === "failed" };
  },
  { isHtmlRefused: true },
);
