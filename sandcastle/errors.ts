export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const firstLineOf = (e: unknown): string => messageOf(e).split("\n")[0] ?? "";

export const exitStatusOf = (e: unknown): number => {
  const status: unknown =
    e !== null && typeof e === "object" && "status" in e ? e.status : undefined;
  return typeof status === "number" ? status : 1;
};

export const preservedWorktreeOf = (e: unknown): string | undefined => {
  const path: unknown =
    e !== null && typeof e === "object" && "preservedWorktreePath" in e
      ? e.preservedWorktreePath
      : undefined;
  return typeof path === "string" && path ? path : undefined;
};
