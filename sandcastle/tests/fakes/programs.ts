import type { TestContext } from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type ExitCodes = Record<string, number>;
export type ProgramCall = {
  call: string;
  folder: string;
  isShown: boolean;
  environment: Record<string, string>;
};
export type FakePrograms = { folder: string; calls: () => ProgramCall[] };

const UNKNOWN_CALL = 99;

const script = (name: string, log: string, exitCodes: ExitCodes): string => `#!/bin/sh
{ printf 'call %s\\n' "${name} $*"; printf 'folder %s\\n' "$(/bin/pwd -P)"; [ /dev/fd/2 -ef /dev/null ]; printf 'hidden %s\\n' $?; /usr/bin/env; } >> "${log}"
case "$*" in
${Object.entries(exitCodes)
  .map(
    ([args, code]) =>
      `"${args}") [ "${name}" != npm ] || /bin/mkdir -p node_modules; exit ${code} ;;`,
  )
  .join("\n")}
esac
echo "${name} $*" >> "${log}.unknown"
exit ${UNKNOWN_CALL}
`;

const callIn = (block: string): ProgramCall => {
  const [call = "", folder = "", hidden, ...variables] = block.split("\n");
  const environment = Object.fromEntries(
    variables.filter(Boolean).map((line) => {
      const [name = "", ...value] = line.split("=");
      return [name, value.join("=")];
    }),
  );
  return {
    call,
    folder: folder.replace("folder ", ""),
    isShown: hidden === "hidden 1",
    environment,
  };
};

export function fakePrograms(t: TestContext, programs: Record<string, ExitCodes>): FakePrograms {
  const folder = mkdtempSync(join(tmpdir(), "fake-programs-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const log = join(folder, "calls.log");
  for (const [name, exitCodes] of Object.entries(programs)) {
    writeFileSync(join(folder, name), script(name, log, exitCodes), { mode: 0o755 });
  }
  return {
    folder,
    calls() {
      if (existsSync(`${log}.unknown`)) {
        const unknown = readFileSync(`${log}.unknown`, "utf8");
        throw new Error(`the fake programs have no answer for: ${unknown}`);
      }
      const calls = existsSync(log) ? readFileSync(log, "utf8") : "";
      return calls
        .split(/^call /m)
        .slice(1)
        .map(callIn);
    },
  };
}
