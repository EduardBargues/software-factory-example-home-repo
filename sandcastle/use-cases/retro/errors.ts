export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const firstLineOf = (e: unknown): string => messageOf(e).split("\n")[0] ?? "";
