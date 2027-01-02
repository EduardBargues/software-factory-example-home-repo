import { shown } from "./report-core.ts";
import type { RetroOrigin, StagedRetroCycle } from "./stage.ts";

export const ref = (repo: string, number: number, title: string): string =>
  `${repo}#${number} "${shown(title)}"`;

export type SecondPostKey = { kind: RetroOrigin["kind"]; url: string };

const SECOND_POST_KEY_NAMES: Record<SecondPostKey["kind"], string> = {
  pr: "PR",
  explore: "Explore run",
};

const keyPrefix = ({ kind, url }: SecondPostKey): string =>
  `- ${SECOND_POST_KEY_NAMES[kind]}: ${url} (`;

export const isRetroTicketOf = (key: SecondPostKey, { body }: { body: string }): boolean =>
  body.split("\n").some((line) => line.startsWith(keyPrefix(key)));

type OriginText = { refs: string; outcome: string; keyLine: string; notes: string[] };

export function originText({ repo, ticket, origin }: StagedRetroCycle): OriginText {
  const ticketRef = ref(repo, ticket.number, ticket.title);
  if (origin.kind === "pr") {
    const { number, title, url, outcome } = origin.pr;
    return {
      refs: `${ticketRef}, PR ${ref(repo, number, title)}`,
      outcome,
      keyLine: `${keyPrefix({ kind: "pr", url })}${outcome})`,
      notes:
        origin.prDiff === "too-large" ? ["- Diff: not staged, GitHub says it is too large"] : [],
    };
  }
  const { verdict, reason, runUrl } = origin;
  return {
    refs: ticketRef,
    outcome: `explore verdict ${verdict}: ${shown(reason).replace(/\.$/, "")}`,
    keyLine: `${keyPrefix({ kind: "explore", url: runUrl })}${verdict})`,
    notes: [],
  };
}
