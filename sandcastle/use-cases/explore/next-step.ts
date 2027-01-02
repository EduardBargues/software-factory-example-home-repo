import type { IssueRef } from "../../adapters/github/client.ts";
import { protectedOf } from "./protected-paths.ts";
import { codeList } from "./report-core.ts";
import type { ExploreReport } from "./report.ts";

export type Owner = "sf:local" | "sf:github";

export type NextStep = { note: string; startsImplement: boolean; closesTicket: boolean };

export function easyCallNextStep({ where }: ExploreReport): NextStep {
  const touched = protectedOf(where.map(({ path }) => path));
  if (touched.length) {
    return {
      note: `✋ **Next step:** a human has to build this: it touches a protected path (${codeList(touched)}), so implement doesn't start.`,
      startsImplement: false,
      closesTicket: false,
    };
  }
  return {
    note: "✅ **Next step:** none for you: implement starts on its own.",
    startsImplement: true,
    closesTicket: false,
  };
}

const exploreAgain = ({ number }: IssueRef, owner: Owner): string =>
  owner === "sf:local"
    ? `run \`./.sandcastle/start.sh explore ${number} --post\``
    : "remove the `agent:explore` label and add it again";

export function nextStepOf(report: ExploreReport, ticket: IssueRef, owner: Owner): NextStep {
  switch (report.verdict.value) {
    case "easy-call":
      return easyCallNextStep(report);
    case "needs-a-human":
      return {
        note: "🧑‍🏫 **Next step:** apply the `agent:grill-with-docs` label to grill this ticket in Slack, or pick it up by hand.",
        startsImplement: false,
        closesTicket: false,
      };
    case "already-built":
      return {
        note: "✅ **Next step:** none: the behaviour already exists, so the ticket is closed as completed.",
        startsImplement: false,
        closesTicket: true,
      };
    case "blocked":
      return {
        note: `⛔ **Next step:** add what is missing, then ${exploreAgain(ticket, owner)}.`,
        startsImplement: false,
        closesTicket: false,
      };
  }
}
