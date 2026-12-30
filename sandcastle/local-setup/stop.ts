export class SetupStop extends Error {
  readonly result: "refused" | "failed";

  constructor(result: "refused" | "failed", reason: string) {
    super(reason);
    this.result = result;
  }
}

export const refuse = (reason: string): never => {
  throw new SetupStop("refused", reason);
};

export const fail = (reason: string): never => {
  throw new SetupStop("failed", reason);
};
