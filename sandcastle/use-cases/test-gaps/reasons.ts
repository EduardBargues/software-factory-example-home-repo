export type Reason = { file: string; from: number; to: number; text: string; whole: boolean };

const HIDDEN = /(?<!`)<!--[\s\S]*?(?:-->|(?![\s\S]))/g;
const CODE_BLOCK = /^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1.*$|(?![\s\S]))/gm;
const BULLET = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const LEFT = /^\*\*Left:\*\*/;
const NEW_SECTION = /^(?:#{1,6}\s|\*\*[^*]+\*\*)/;
const LOCATION = /`([^`]+):(\d+)(?:-(\d+))?`/;
const A_FILE = /^`([\w./@+-]+\.\w+)`(.*)$/;
const SEPARATOR = /(?:\s*[,;/&]\s*|\s+)(?:and\s+)?/;
const LOCATIONS = new RegExp(
  `^(${LOCATION.source}(?:${SEPARATOR.source}${LOCATION.source})*)(.*)$`,
);
const MORE_TO_COME = /(?:[,;/&]|\band)$/;
const CODE_SPAN = /`[^`]*`/g;
const A_WORD = /\p{L}/u;

const indentOf = (line: string): number => line.length - line.trimStart().length;

export const reasonsIn = (body: string): Reason[] => entriesUnderLeft(body).flatMap(reasonsOf);

function entriesUnderLeft(body: string): string[] {
  const entries: string[] = [];
  let left: number | undefined;
  let entry = "";
  const endEntry = () => {
    entries.push(entry);
    entry = "";
  };
  for (const line of body.replace(HIDDEN, "").replace(CODE_BLOCK, "").split(/\r?\n/)) {
    const text = line.replace(BULLET, "").trim();
    const named = LOCATIONS.test(text);
    if (LEFT.test(text)) {
      endEntry();
      left = indentOf(line);
      entry = text.replace(LEFT, "").trim();
    } else if (NEW_SECTION.test(text) || (text && !named && indentOf(line) < (left ?? 0))) {
      endEntry();
      left = undefined;
    } else if (left !== undefined) {
      const startsEntry = BULLET.test(line) || (named && !MORE_TO_COME.test(entry));
      if (!text || startsEntry) endEntry();
      entry = `${entry} ${text}`.trim();
    }
  }
  endEntry();
  return entries;
}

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
