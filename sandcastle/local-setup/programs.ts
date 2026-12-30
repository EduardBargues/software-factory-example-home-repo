import { spawnSync } from "node:child_process";

export type Programs = {
  succeeds: (program: string, ...programArguments: string[]) => boolean;
  succeedsInTerminal: (program: string, ...programArguments: string[]) => boolean;
};

export const programsWith = (env: NodeJS.ProcessEnv, cwd?: string): Programs => ({
  succeeds: (program, ...programArguments) =>
    spawnSync(program, programArguments, { env, cwd, stdio: "ignore" }).status === 0,
  succeedsInTerminal: (program, ...programArguments) =>
    spawnSync(program, programArguments, { env, cwd, stdio: "inherit" }).status === 0,
});
