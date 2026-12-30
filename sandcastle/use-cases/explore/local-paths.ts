export type LocalPaths = { checkout: string; home: string };

const LOCAL_PATH =
  /(?:^|[\s`'"(])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const HTML = /<\/?[A-Za-z!][^>]*>/;

function leaksIn(text: string, { checkout, home }: LocalPaths): string[] {
  const namesFolder = [checkout, home].some((folder) => folder && text.includes(folder));
  return [
    ...(HTML.test(text) ? ["HTML/tags are not allowed"] : []),
    ...(namesFolder || LOCAL_PATH.test(text) ? ["contains a local/absolute path"] : []),
  ];
}

export function leakErrors(value: unknown, paths: LocalPaths, at = ""): string[] {
  if (typeof value === "string") {
    return leaksIn(value, paths).map((error) => `${at || "(report)"}: ${error}`);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown, index) => leakErrors(item, paths, `${at}[${index}]`));
  }
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([field, item]) =>
    leakErrors(item, paths, at ? `${at}.${field}` : field),
  );
}
