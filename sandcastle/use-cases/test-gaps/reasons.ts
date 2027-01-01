import { entriesUnderLeft } from "./left-entries.ts";
import { LOCATION, LOCATIONS } from "./locations.ts";

export type Reason = { file: string; from: number; to: number; text: string; whole: boolean };

const A_FILE = /^`([\w./@+-]+\.\w+)`(.*)$/;
const CODE_SPAN = /`[^`]*`/g;
const A_WORD = /\p{L}/u;

export const reasonsIn = (body: string): Reason[] => entriesUnderLeft(body).flatMap(reasonsOf);

function reasonsOf(entry: string): Reason[] {
  const found = LOCATIONS.exec(entry);
  if (!found) return fileReasonOf(entry);
  const text = textOf(found.at(-1));
  if (!text) return [];
  return [...(found[1] ?? "").matchAll(new RegExp(LOCATION, "g"))].map(
    ([, file = "", from, to]) => ({
      file,
      from: Number(from),
      to: Number(to ?? from),
      text,
      whole: false,
    }),
  );
}

function fileReasonOf(entry: string): Reason[] {
  const [, file = "", rest] = A_FILE.exec(entry) ?? [];
  const text = textOf(rest);
  return text ? [{ file, from: Number.NaN, to: Number.NaN, text, whole: true }] : [];
}

function textOf(rest: string | undefined): string | undefined {
  const text = (rest ?? "").replace(/^[\s:,–—-]+/, "");
  return A_WORD.test(text.replace(CODE_SPAN, "")) ? text : undefined;
}
