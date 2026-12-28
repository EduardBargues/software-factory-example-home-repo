type Command = { repo?: string; intervalSeconds: number; once: boolean; dryRun: boolean };

const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;
const DAY_SECONDS = 24 * 60 * 60;

export function commandOf(commandLine: readonly string[]): {
  command: Command;
  problems: string[];
} {
  const command: Command = { intervalSeconds: 60, once: false, dryRun: false };
  const problems: string[] = [];
  const seen = new Set<string>();
  const left = commandLine.values();
  for (const name of left) {
    if (seen.has(name)) problems.push(`${name} is given more than once`);
    seen.add(name);
    switch (name) {
      case "--once":
        command.once = true;
        break;
      case "--dry-run":
        command.dryRun = true;
        break;
      case "--repo": {
        const value = left.next().value ?? "";
        if (!REPO.test(value)) problems.push("--repo must be owner/name");
        command.repo = value;
        break;
      }
      case "--interval": {
        const value = left.next().value ?? "";
        const seconds = Number(value);
        if (!/^\d+$/.test(value) || seconds < 1 || seconds > DAY_SECONDS) {
          problems.push(`--interval must be a whole number of seconds from 1 to ${DAY_SECONDS}`);
        }
        command.intervalSeconds = seconds;
        break;
      }
      default:
        problems.push(`unknown argument ${name}`);
    }
  }
  return { command, problems };
}
