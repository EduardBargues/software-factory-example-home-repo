export const MIN_NODE_MAJOR = 24;

export function nodeVersionProblem(version: string): string | undefined {
  const major = Number(version.replace(/^v/, "").split(".")[0]);
  if (Number.isInteger(major) && major >= MIN_NODE_MAJOR) return undefined;
  return `Node ${version} is too old — the local factory needs Node >= ${MIN_NODE_MAJOR} (it runs TypeScript through Node's type stripping). Upgrade and re-run.`;
}
