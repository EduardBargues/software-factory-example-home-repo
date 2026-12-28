export type Reason = { file: string; from: number; to: number; text: string };

const HIDDEN = /<!--[\s\S]*?(?:-->|(?![\s\S]))/g;
const CODE_BLOCK = /^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1.*$|(?![\s\S]))/gm;
const LEFT = /\*\*Left:\*\*/;
const HEADING = /^#{1,6}\s/;
const LOCATION = /`([^`]+):(\d+)(?:-(\d+))?`/;
const LOCATIONS = new RegExp(
  `^\\s*(?:[-*]\\s+)?(${LOCATION.source}(?:(?:\\s*,\\s*|\\s+)(?:and\\s+)?${LOCATION.source})*)(.*)$`,
);
const A_WORD = /\p{L}/u;

export function reasonsIn(body: string): Reason[] {
  const reasons: Reason[] = [];
  let underLeft = false;
  for (const line of body.replace(HIDDEN, "").replace(CODE_BLOCK, "").split(/\r?\n/)) {
    if (HEADING.test(line)) underLeft = false;
    const [, besideLeft] = line.split(LEFT);
    if (besideLeft !== undefined) underLeft = true;
    if (underLeft) reasons.push(...reasonsOn(besideLeft ?? line));
  }
  return reasons;
}

function reasonsOn(line: string): Reason[] {
  const found = LOCATIONS.exec(line);
  const locations = found?.[1] ?? "";
  const text = (found?.at(-1) ?? "").replace(/^[\s:,–—-]+/, "").trim();
  if (!A_WORD.test(text)) return [];
  return [...locations.matchAll(new RegExp(LOCATION, "g"))].map(([, file = "", from, to]) => ({
    file,
    from: Number(from),
    to: Number(to ?? from),
    text,
  }));
}
