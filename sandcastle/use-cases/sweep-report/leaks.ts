const LOCAL_PATH =
  /(?:^|[\s`'"(])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const TAG_START_RE = /<\/?[A-Za-z!]/;
const ESCAPE_OR_BACKTICKS_RE = /\\[\s\S]|`+/g;
const SHOWN_AS_CODE = ["location", "comment", "quote", "sketch"];

function outsideCodeSpans(v: string): string {
  let kept = "";
  let from = 0;
  for (const m of v.matchAll(ESCAPE_OR_BACKTICKS_RE)) {
    if (m.index < from || m[0][0] !== "`") continue;
    const closer = new RegExp(`(?<!\`)${m[0]}(?!\`)`, "g");
    closer.lastIndex = m.index + m[0].length;
    const close = closer.exec(v);
    if (!close) continue;
    kept += `${v.slice(from, m.index)} `;
    from = close.index + m[0].length;
  }
  return kept + v.slice(from);
}

export function leakErrors(value: unknown, localFolders: readonly string[], field = ""): string[] {
  if (typeof value === "string") {
    const isLocal =
      LOCAL_PATH.test(value) || localFolders.some((folder) => folder && value.includes(folder));
    return [
      ...(TAG_START_RE.test(outsideCodeSpans(value))
        ? [`${field}: HTML/tags are not allowed`]
        : []),
      ...(isLocal ? [`${field}: contains a local/absolute path`] : []),
    ];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => leakErrors(item, localFolders, `${field}[${i}]`));
  }
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value)
    .filter(([name]) => !SHOWN_AS_CODE.includes(name))
    .flatMap(([name, item]) => leakErrors(item, localFolders, field ? `${field}.${name}` : name));
}
