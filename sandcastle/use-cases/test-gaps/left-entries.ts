import { LOCATIONS } from "./locations.ts";

const HIDDEN = /(?<!`)<!--[\s\S]*?(?:-->|(?![\s\S]))/g;
const CODE_BLOCK = /^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1.*$|(?![\s\S]))/gm;
const BULLET = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const LEFT = /^\*\*Left:\*\*/;
const NEW_SECTION = /^(?:#{1,6}\s|\*\*[^*]+\*\*)/;

const MORE_TO_COME = /(?:[,;/&]|\band)$/;

const indentOf = (line: string): number => line.length - line.trimStart().length;

export function entriesUnderLeft(body: string): string[] {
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
