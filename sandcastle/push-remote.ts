import { execFileSync } from "node:child_process";

function originOf(checkout: string): string {
  try {
    const args = ["-C", checkout, "remote", "get-url", "origin"];
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

export function remoteOf(checkout: string, repo: string | null): string {
  if (!repo) return "origin";
  const [name, owner] = originOf(checkout).trim().replace(/\/$/, "").split(/[/:]/).reverse();
  const originRepo = `${owner}/${name?.replace(/\.git$/, "")}`;
  const isOrigin = originRepo.toLowerCase() === repo.toLowerCase();
  return isOrigin ? "origin" : `https://github.com/${repo}.git`;
}
