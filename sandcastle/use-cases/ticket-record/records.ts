import { z } from "zod";
import { RecordingError, messageOf } from "./kept-runs.ts";
import type { TicketRecord } from "./ticket-record.ts";

export const RECORDS = { branch: "metrics", path: "ticket-records.jsonl" };

const storedRecord = z.looseObject({
  ticket: z.number(),
  pr: z.number(),
  finished_at: z.iso.datetime(),
});

type StoredRecord = z.infer<typeof storedRecord>;

export function parseRecords(text: string): StoredRecord[] {
  const lines = text.split("\n").filter(Boolean);
  try {
    return lines.map((line) => storedRecord.parse(JSON.parse(line)));
  } catch (error) {
    throw new RecordingError({ reason: "unreadable-records", error: messageOf(error) });
  }
}

export function previousFinish(
  records: StoredRecord[],
  ticket: number,
  finishedAt: string,
): number {
  const finishes = records
    .filter((record) => record.ticket === ticket)
    .map((record) => Date.parse(record.finished_at))
    .filter((finish) => finish < Date.parse(finishedAt));
  return Math.max(Number.NEGATIVE_INFINITY, ...finishes);
}

export function withRecord(records: StoredRecord[], record: TicketRecord): string {
  const isNew = records.every(({ pr }) => pr !== record.pr);
  const updated = records.map((old) => (old.pr === record.pr ? record : old));
  return [...updated, ...(isNew ? [record] : [])]
    .map((each) => `${JSON.stringify(each)}\n`)
    .join("");
}
