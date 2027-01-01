import { refuse } from "./stop.ts";

export type Credential = { variable: string; label: string };

export const SUBSCRIPTION_TOKEN = {
  variable: "CLAUDE_CODE_OAUTH_TOKEN",
  label: "subscription token",
};
export const API_KEY = { variable: "ANTHROPIC_API_KEY", label: "Anthropic API key" };
export const CREDENTIALS: Credential[] = [SUBSCRIPTION_TOKEN, API_KEY];

export const withoutClaudeCredentials = (environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(environment).filter(
      ([name]) => !CREDENTIALS.some(({ variable }) => variable === name),
    ),
  );

export function onlyCredentialIn(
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
