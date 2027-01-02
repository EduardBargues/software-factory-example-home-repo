import { failureOf } from "../../adapters/github/client.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import { commentOn } from "../../adapters/github/comments.ts";
import { addLabels, closeIssue, removeLabel } from "../../adapters/github/issues.ts";
import { easyCallNextStep, nextStepOf } from "./next-step.ts";
import type { NextStep, Owner } from "./next-step.ts";
import { renderReport } from "./report-render.ts";
import type { ExploreReport } from "./report.ts";
import type { Verdict } from "./report-shape.ts";
import { ExploreStopped } from "./stopped.ts";

type Part = { does: string; send: () => Promise<unknown> };

const LOCAL_FOOTER = "<sub>— local sandcastle explore runner (coexisting pilot)</sub>";

async function sendInOrder(parts: readonly Part[]): Promise<void> {
  const done: string[] = [];
  for (const { does, send } of parts) {
    try {
      await send();
    } catch (error) {
      const { outcome, reason } = failureOf(error);
      const maybe = outcome === "unknown" ? " (it may have worked anyway)" : "";
      throw new ExploreStopped(
        "failed",
        `can't ${does}: ${reason}${maybe}; already done: ${done.join(", ") || "nothing"}`,
        { posted: done.length > 0 },
      );
    }
    done.push(does);
  }
}

function setLabels(ticket: IssueRef, owner: Owner, value: Verdict, github: typeof fetch): Part[] {
  const verdict = `verdict:${value}`;
  let labels: string[];
  return [
    {
      does: "set the labels",
      send: async () => {
        labels = await addLabels(ticket, [owner, verdict], github);
      },
    },
    {
      does: "remove the old verdict",
      send: async () => {
        for (const label of labels) {
          if (label.startsWith("verdict:") && label !== verdict) {
            await removeLabel(ticket, label, github);
          }
        }
      },
    },
  ];
}

const comment = (does: string, ticket: IssueRef, body: string, github: typeof fetch): Part => ({
  does,
  send: () => commentOn(ticket, body, github),
});

const startImplement = (
  { startsImplement }: NextStep,
  ticket: IssueRef,
  github: typeof fetch,
): Part[] =>
  startsImplement
    ? [{ does: "start implement", send: () => addLabels(ticket, ["agent:implement"], github) }]
    : [];

const closeTicket = ({ closesTicket }: NextStep, ticket: IssueRef, github: typeof fetch): Part[] =>
  closesTicket ? [{ does: "close the ticket", send: () => closeIssue(ticket, github) }] : [];

const reportAndLabels = (
  ticket: IssueRef,
  report: ExploreReport,
  { owner, below }: { owner: Owner; below: string[] },
  github: typeof fetch,
): Part[] => [
  comment("post the report", ticket, [renderReport(report), ...below].join("\n\n"), github),
  ...setLabels(ticket, owner, report.verdict.value, github),
];

export async function publishLocally(
  ticket: IssueRef,
  report: ExploreReport,
  github: typeof fetch,
): Promise<void> {
  const owner = "sf:local";
  const next = nextStepOf(report, ticket, owner);
  await sendInOrder([
    ...reportAndLabels(ticket, report, { owner, below: [next.note, LOCAL_FOOTER] }, github),
    ...closeTicket(next, ticket, github),
    ...startImplement(next, ticket, github),
  ]);
}

export async function publishBeforeHandOff(
  ticket: IssueRef,
  report: ExploreReport,
  github: typeof fetch,
): Promise<void> {
  const owner = "sf:github";
  const next = nextStepOf(report, ticket, owner);
  const below = report.verdict.value === "easy-call" ? [] : [next.note];
  await sendInOrder([
    ...reportAndLabels(ticket, report, { owner, below }, github),
    ...closeTicket(next, ticket, github),
  ]);
}

export async function handOff(
  ticket: IssueRef,
  report: ExploreReport,
  github: typeof fetch,
): Promise<void> {
  const { value } = report.verdict;
  if (value !== "easy-call") {
    throw new ExploreStopped(
      // Stryker disable next-line StringLiteral: only the cloud hands off, and it fails the step whatever the result
      "failed",
      `only an easy-call is handed off, not ${value}`,
    );
  }
  const next = easyCallNextStep(report);
  await sendInOrder([
    ...startImplement(next, ticket, github),
    comment("post the next step", ticket, next.note, github),
  ]);
}
