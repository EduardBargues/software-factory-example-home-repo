import type { Programs } from "./programs.ts";
import { fail, refuse } from "./stop.ts";
import { answerTo } from "./terminal.ts";
import type { Terminal } from "./terminal.ts";

const HOW_TO_INSTALL = "install it from https://cli.github.com, or with 'brew install gh'";

async function installGithubCli(programs: Programs, terminal: Terminal): Promise<void> {
  if (!programs.succeeds("brew", "--version")) refuse(`gh is missing: ${HOW_TO_INSTALL}`);
  const text = "gh is missing. Install it with Homebrew now? [y/N] ";
  const answer = await answerTo(terminal, { text, isAnswerSecret: false });
  if (!/^y/i.test(answer)) refuse(`gh is missing: ${HOW_TO_INSTALL}`);
  if (!programs.succeedsInTerminal("brew", "install", "gh")) {
    fail(`'brew install gh' failed: ${HOW_TO_INSTALL}`);
  }
}

export async function setUpGithubCli(programs: Programs, terminal: Terminal): Promise<void> {
  terminal.print({ kind: "step", text: "GitHub CLI" });
  if (!programs.succeeds("gh", "--version")) await installGithubCli(programs, terminal);
  if (!programs.succeeds("gh", "auth", "status")) {
    const text = "gh is not logged in, and the factory reads and labels issues with your login.";
    terminal.print({ kind: "warning", text });
    if (!programs.succeedsInTerminal("gh", "auth", "login")) {
      fail(
        "the gh login did not finish: run 'gh auth login', then start again. If GH_TOKEN is set in your shell or .sandcastle/.env, fix or remove it first",
      );
    }
  }
  terminal.print({ kind: "done", text: "gh is logged in" });
}
