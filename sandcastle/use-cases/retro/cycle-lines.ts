import type { TimelineEvent } from "../../adapters/github/histories.ts";

export const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();
export const list = (items: readonly string[]): string =>
  items.length ? items.join("\n") : "None.";

function eventLines(e: TimelineEvent): string[] {
  const head = [
    `- ${e.at ?? "?"} ${e.event}`,
    e.label ? ` ${e.label}` : "",
    e.actor ? ` by ${e.actor}` : "",
    e.source ? ` from ${e.source}` : "",
  ].join("");
  const quoted = e.body ? e.body.split("\n").map((l) => `  > ${l}`) : [];
  return [head, ...quoted];
}

export const timeline = (events: readonly TimelineEvent[]): string =>
  events.length ? events.flatMap(eventLines).join("\n") : "None.";
