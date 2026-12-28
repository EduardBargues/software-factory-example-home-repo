import type { TestContext } from "node:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageRetro } from "../../interface.ts";
import type { RetroStaging } from "../../interface.ts";
import { newCycle } from "../fakes/github-cycle.ts";
import { fakeGithub } from "../fakes/github.ts";
import type { FakeGithub } from "../fakes/github.ts";

export { at, commented, committed, newTicket, reviewComment } from "../fakes/github-cycle.ts";

export type Cycle = ReturnType<typeof newCycle>;

type Files = Record<string, string>;

type Asked = {
  repo?: string;
  pr?: number;
  failures?: FakeGithub["failures"];
  stageHolds?: Files;
};

const filesIn = (folder: string): Files | undefined =>
  existsSync(folder)
    ? Object.fromEntries(
        readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), "utf8")]),
      )
    : undefined;

export async function stage(
  t: TestContext,
  change: (cycle: Cycle) => void = () => {},
  { repo = "acme/shop", pr = 9, failures = [], stageHolds }: Asked = {},
): Promise<{ staging: RetroStaging; files: Files | undefined }> {
  const cycle = newCycle();
  change(cycle);
  const github = fakeGithub(t, [], { cycle });
  github.failures = failures;
  const root = mkdtempSync(join(tmpdir(), "retro-staging-"));
  t.after(() => rmSync(root, { recursive: true }));
  const stageDir = join(root, ".factory", "retro");
  if (stageHolds) mkdirSync(stageDir, { recursive: true });
  for (const [name, text] of Object.entries(stageHolds ?? {})) {
    writeFileSync(join(stageDir, name), text);
  }
  const staging = await stageRetro({ repo, pr }, { github: github.fetch, stageDir });
  return { staging, files: filesIn(stageDir) };
}
