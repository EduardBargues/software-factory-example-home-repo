export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const firstLineOf = (e: unknown): string => String(messageOf(e).split("\n", 1));
