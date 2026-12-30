import { refuse } from "./stop.ts";

export type SetupMessage = { kind: "step" | "done" | "warning" | "info"; text: string };
export type SetupQuestion = { text: string; isAnswerSecret: boolean };

export type Terminal = {
  print: (message: SetupMessage) => void;
  ask: (question: SetupQuestion) => Promise<string>;
};

export async function answerTo(terminal: Terminal, question: SetupQuestion): Promise<string> {
  try {
    return (await terminal.ask(question)).trim();
  } catch {
    return refuse(
      `there is no terminal to ask you in: '${question.text}'. Run ./.sandcastle/start.sh --setup in one`,
    );
  }
}
