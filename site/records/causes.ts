import type { ChildRepo } from "./load.ts";

export type Causes = { has: (repo: ChildRepo, ticket: number) => boolean };

const CAUSE = /^caused by[ \t]+([\w.-]+\/[\w.-]+)?#(\d+)[ \t]*(?:\.[ \t]*)?$/gim;

const keyOf = (repo: string, ticket: number | string): string => `${repo}#${ticket}`.toLowerCase();

function causesIn({ repository_url, body }: Record<string, unknown>): string[] {
  const repo = String(repository_url).replace("https://api.github.com/repos/", "");
  const text = typeof body === "string" ? body : "";
  return [...text.matchAll(CAUSE)].map(([, named = repo, ticket]) => keyOf(named, String(ticket)));
}

function queryFor(repos: ChildRepo[]): string[] {
  const owners = new Set(repos.map((repo) => repo.slice(0, repo.indexOf("/"))));
  return [
    '"caused by" in:body is:issue',
    ...repos.map((repo) => `repo:${repo}`),
    ...[...owners].map((owner) => `author:${owner}`),
  ];
}

async function searchCauses(repos: ChildRepo[], github: typeof fetch): Promise<string[] | null> {
  const query = queryFor(repos);
  const url = `https://api.github.com/search/issues?q=${encodeURIComponent(query.join(" "))}&per_page=100`;
  const response = await github(url);
  if (!response.ok) return null;
  const { total_count, incomplete_results, items } = (await response.json()) as {
    total_count: number;
    incomplete_results: boolean;
    items: Record<string, unknown>[];
  };
  const isPartial = incomplete_results || total_count > items.length;
  return isPartial ? null : items.flatMap(causesIn);
}

export async function readCauses(repos: ChildRepo[], github: typeof fetch): Promise<Causes | null> {
  const causeKeys = repos.length === 0 ? [] : await searchCauses(repos, github).catch(() => null);
  if (!causeKeys) return null;
  const causes = new Set(causeKeys);
  return { has: (repo, ticket) => causes.has(keyOf(repo, ticket)) };
}
