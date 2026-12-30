export type StopResult = "refused" | "failed";

export class SetupStop extends Error {
  readonly result: StopResult;

  constructor(result: StopResult, reason: string) {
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
