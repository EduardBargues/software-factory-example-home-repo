export type ClaudeCredential = "oauth-token" | "api-key";

export const CREDENTIAL_VARS: Record<ClaudeCredential, string> = {
  "oauth-token": "CLAUDE_CODE_OAUTH_TOKEN",
  "api-key": "ANTHROPIC_API_KEY",
};

export const CREDENTIAL_LABELS: Record<ClaudeCredential, string> = {
  "oauth-token": "subscription token",
  "api-key": "Anthropic API key",
};

const ALL: ClaudeCredential[] = ["oauth-token", "api-key"];

const assignment = (line: string): { name: string; value: string } | undefined => {
  const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
  return m?.[1] === undefined ? undefined : { name: m[1], value: (m[2] ?? "").trim() };
};

export function credentialChoice(answer: string): ClaudeCredential | undefined {
  const a = answer.trim();
  if (a === "" || a === "1") return "oauth-token";
  if (a === "2") return "api-key";
  return undefined;
}

export function credentialInEnvFile(content: string): ClaudeCredential | undefined {
  for (const line of content.split("\n")) {
    const a = assignment(line);
    if (!a || a.value === "") continue;
    const found = ALL.find((c) => CREDENTIAL_VARS[c] === a.name);
    if (found) return found;
  }
  return undefined;
}

export function envFileWith(existing: string, choice: ClaudeCredential, secret: string): string {
  const credentialNames = new Set(Object.values(CREDENTIAL_VARS));
  const kept = existing
    .split("\n")
    .filter((line) => {
      const a = assignment(line);
      return !a || !credentialNames.has(a.name);
    })
    .filter((line) => !line.startsWith("# Sandbox credential"))
    .join("\n")
    .trim();
  return (
    "# Sandbox credential — gitignored, per-dev. NEVER commit. Sourced by the runner.\n" +
    (kept ? `${kept}\n` : "") +
    `${CREDENTIAL_VARS[choice]}=${secret}\n`
  );
}

export function shadowedVars(choice: ClaudeCredential): string[] {
  return ALL.filter((c) => c !== choice).map((c) => CREDENTIAL_VARS[c]);
}
