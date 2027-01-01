import { parseEnv } from "node:util";
import { askWhichCredential, mintSubscriptionToken } from "./credential-prompts.ts";
import { CREDENTIALS, SUBSCRIPTION_TOKEN, onlyCredentialIn } from "./known-credentials.ts";
import type { Credential } from "./known-credentials.ts";
import type { Programs } from "./programs.ts";
import { writeSettingsFile } from "./settings-file.ts";
import { refuse } from "./stop.ts";
import { answerTo } from "./terminal.ts";
import type { Terminal } from "./terminal.ts";

export { withoutClaudeCredentials } from "./known-credentials.ts";

const HEADER = "# Sandbox credential: gitignored, per-dev. NEVER commit. Sourced by the runner.";
const OLD_LINE =
  /^\s*(?:export\s+)?(?:CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY)\s*=|^# Sandbox credential/;
const settingsWith = (settings: string, { variable }: Credential, secret: string): string => {
  const lines = settings.split("\n").filter((line) => !OLD_LINE.test(line));
  const kept = lines.join("\n").trim();
  return `${HEADER}\n${kept && `${kept}\n`}${variable}=${secret}\n`;
};

type CredentialSetup = {
  shell: NodeJS.ProcessEnv;
  settings: string;
  settingsFile: string;
  isAskedAgain: boolean;
};

export async function setUpCredential(
  { shell, settings, settingsFile, isAskedAgain }: CredentialSetup,
  programs: Programs,
  terminal: Terminal,
): Promise<NodeJS.ProcessEnv> {
  const { print } = terminal;
  print({ kind: "step", text: "Claude credential" });
  if (!isAskedAgain) {
    const stored = onlyCredentialIn(parseEnv(settings), ".sandcastle/.env");
    if (stored) {
      for (const { variable } of CREDENTIALS) {
        if (variable === stored.variable || !shell[variable]?.trim()) continue;
        const text = `Ignoring ${variable} from your shell: the ${stored.label} in .sandcastle/.env is used.`;
        print({ kind: "warning", text });
      }
      const text = `Using the ${stored.label} in .sandcastle/.env (--setup changes it).`;
      print({ kind: "done", text });
      return { [stored.variable]: stored.secret };
    }
    const exported = onlyCredentialIn(shell, "your shell");
    if (exported) {
      print({ kind: "done", text: `Using the ${exported.label} from your shell.` });
      return { [exported.variable]: exported.secret };
    }
  }

  const why = "The sandbox needs its own Claude credential: it can't use your Keychain login.";
  print({ kind: "warning", text: why });
  const chosen = await askWhichCredential(terminal);
  if (chosen === SUBSCRIPTION_TOKEN) mintSubscriptionToken(programs, terminal);
  const question = `Paste the ${chosen.label} (input hidden), or press Enter to abort: `;
  const secret = await answerTo(terminal, { text: question, isAnswerSecret: true });
  if (!secret) refuse(`no ${chosen.label} was entered: start again when you have one`);
  writeSettingsFile(settingsFile, settingsWith(settings, chosen, secret));
  const text = `Saved the ${chosen.label} to .sandcastle/.env, readable only by you. It will never be committed.`;
  print({ kind: "done", text });
  return { [chosen.variable]: secret };
}
