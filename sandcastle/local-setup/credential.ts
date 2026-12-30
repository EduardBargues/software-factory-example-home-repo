import { parseEnv } from "node:util";
import type { Programs } from "./programs.ts";
import { writeSettingsFile } from "./settings-file.ts";
import { refuse } from "./stop.ts";
import { answerTo } from "./terminal.ts";
import type { Terminal } from "./terminal.ts";

type Credential = { variable: string; label: string };

const SUBSCRIPTION_TOKEN = { variable: "CLAUDE_CODE_OAUTH_TOKEN", label: "subscription token" };
const API_KEY = { variable: "ANTHROPIC_API_KEY", label: "Anthropic API key" };
const CREDENTIALS: Credential[] = [SUBSCRIPTION_TOKEN, API_KEY];

const HEADER = "# Sandbox credential: gitignored, per-dev. NEVER commit. Sourced by the runner.";
const OLD_LINE =
  /^\s*(?:export\s+)?(?:CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY)\s*=|^# Sandbox credential/;

export const withoutClaudeCredentials = (environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(environment).filter(
      ([name]) => !CREDENTIALS.some(({ variable }) => variable === name),
    ),
  );

function onlyCredentialIn(
  environment: NodeJS.ProcessEnv,
  place: string,
): (Credential & { secret: string }) | undefined {
  const found = CREDENTIALS.flatMap((credential) => {
    const secret = environment[credential.variable]?.trim();
    return secret ? [{ ...credential, secret }] : [];
  });
  if (found.length > 1) {
    const names = found.map(({ variable }) => variable).join(" and ");
    refuse(
      `both ${names} are set in ${place}, so it isn't clear which account pays: run ./.sandcastle/start.sh --setup to keep one`,
    );
  }
  return found[0];
}

async function askWhichCredential(terminal: Terminal): Promise<Credential> {
  const choices = [
    "Which Claude credential should the local agents use?",
    `  1) ${SUBSCRIPTION_TOKEN.label}: claude setup-token, subscription billing (default)`,
    `  2) ${API_KEY.label}: API billing`,
  ];
  for (const text of choices) terminal.print({ kind: "info", text });
  while (true) {
    const answer = await answerTo(terminal, { text: "Choose [1/2]: ", isAnswerSecret: false });
    if (answer === "" || answer === "1") return SUBSCRIPTION_TOKEN;
    if (answer === "2") return API_KEY;
    terminal.print({ kind: "warning", text: "Answer 1 or 2 (Enter picks 1)." });
  }
}

function mintSubscriptionToken(programs: Programs, { print }: Terminal): void {
  if (!programs.succeeds("claude", "--version")) {
    const text =
      "The claude CLI isn't installed: run 'claude setup-token' on a machine that has it.";
    print({ kind: "warning", text });
    return;
  }
  const text = "Follow the browser prompt, then copy the token that claude setup-token prints.";
  print({ kind: "info", text });
  if (!programs.succeedsInTerminal("claude", "setup-token")) {
    const problem = "claude setup-token did not finish: paste the token if you have it.";
    print({ kind: "warning", text: problem });
  }
}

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
