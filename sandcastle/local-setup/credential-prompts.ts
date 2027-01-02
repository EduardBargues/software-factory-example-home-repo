import type { Programs } from "./programs.ts";
import { API_KEY, SUBSCRIPTION_TOKEN } from "./known-credentials.ts";
import type { Credential } from "./known-credentials.ts";
import { answerTo } from "./terminal.ts";
import type { Terminal } from "./terminal.ts";

export async function askWhichCredential(terminal: Terminal): Promise<Credential> {
  const choices = [
    "Which Claude credential should the local agents use?",
    `  1) ${SUBSCRIPTION_TOKEN.label}: claude setup-token, subscription billing (default)`,
    `  2) ${API_KEY.label}: API billing`,
  ];
  for (const text of choices) terminal.print({ kind: "info", text });
  return await chosenCredential(terminal);
}

async function chosenCredential(terminal: Terminal): Promise<Credential> {
  const answer = await answerTo(terminal, { text: "Choose [1/2]: ", isAnswerSecret: false });
  if (answer === "" || answer === "1") return SUBSCRIPTION_TOKEN;
  if (answer === "2") return API_KEY;
  terminal.print({ kind: "warning", text: "Answer 1 or 2 (Enter picks 1)." });
  return await chosenCredential(terminal);
}

export function mintSubscriptionToken(programs: Programs, { print }: Terminal): void {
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
