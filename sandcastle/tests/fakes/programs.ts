import type { TestContext } from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type ExitCodes = Record<string, number>;
export type ProgramCall = { call: string; folder: string; environment: Record<string, string> };
export type FakePrograms = { folder: string; calls: () => ProgramCall[] };

const UNKNOWN_CALL = 99;

const script = (name: string, log: string, exitCodes: ExitCodes): string => `#!/bin/sh
{ printf 'call %s\\n' "${name} $*"; printf 'folder %s\\n' "$(/bin/pwd -P)"; /usr/bin/env; } >> "${log}"
case "$*" in
${Object.entries(exitCodes)
  .map(
    ([args, code]) =>
      `"${args}") [ "${name}" != npm ] || /bin/mkdir -p node_modules; exit ${code} ;;`,
  )
  .join("\n")}
esac
echo "the fake ${name} has no answer for $*" >&2
exit ${UNKNOWN_CALL}
`;

const callIn = (block: string): ProgramCall => {
  const [call = "", folder = "", ...variables] = block.split("\n");
  const environment = Object.fromEntries(
    variables.filter(Boolean).map((line) => {
      const [name = "", ...value] = line.split("=");
      return [name, value.join("=")];
    }),
  );
  return { call, folder: folder.replace("folder ", ""), environment };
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
    calls: () =>
      existsSync(log)
        ? readFileSync(log, "utf8")
            .split(/^call /m)
            .slice(1)
            .map(callIn)
        : [],
  };
}
