type Command = { repo?: string; intervalSeconds: number; once: boolean; dryRun: boolean };

const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;
const DAY_SECONDS = 24 * 60 * 60;
const TAKES_A_VALUE = ["--repo", "--interval"];

export function commandOf(commandLine: readonly string[]): Command | { problems: string[] } {
  const command: Command = { intervalSeconds: 60, once: false, dryRun: false };
  const problems: string[] = [];
  const seen = new Set<string>();
  const left = [...commandLine];
  for (let name = left.shift(); name !== undefined; name = left.shift()) {
    if (seen.has(name)) problems.push(`${name} is given more than once`);
    seen.add(name);
    const hasValue =
      TAKES_A_VALUE.includes(name) && left[0] !== undefined && !left[0].startsWith("--");
    const value = hasValue ? String(left.shift()) : "";
    switch (name) {
      case "--once":
        command.once = true;
        break;
      case "--dry-run":
        command.dryRun = true;
        break;
      case "--repo":
        if (!REPO.test(value)) problems.push("--repo must be owner/name");
        command.repo = value;
        break;
      case "--interval":
        command.intervalSeconds = /^\d+$/.test(value) ? Number(value) : 0;
        if (command.intervalSeconds < 1 || command.intervalSeconds > DAY_SECONDS) {
          problems.push(`--interval must be a whole number of seconds from 1 to ${DAY_SECONDS}`);
        }
        break;
      default:
        problems.push(`unknown argument ${name}`);
    }
  }
  return problems.length ? { problems } : command;
}
