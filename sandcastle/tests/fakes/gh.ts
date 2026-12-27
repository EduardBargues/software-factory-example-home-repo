import type { TestContext } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export type FakeGh = {
  keep: (run: { id: number; artifact: string; files: Record<string, string> }) => void;
};

const SCRIPT = `#!/bin/sh
if [ "$1 $2 $4 $6 $8" != "run download -R -n -D" ]; then
  echo "gh's fake has no answer for $*" >&2
  exit 2
fi
kept="$(dirname "$0")/runs/$5/$3/$7"
if [ ! -d "$kept" ]; then
  echo "no artifact matches any of the names or patterns provided" >&2
  exit 1
fi
mkdir -p "$9" && cp "$kept"/* "$9"
`;

export function fakeGh(t: TestContext, repo: string): FakeGh {
  const bin = mkdtempSync(join(tmpdir(), "fake-gh-"));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(bin, { recursive: true });
  });
  writeFileSync(join(bin, "gh"), SCRIPT, { mode: 0o755 });
  process.env.PATH = `${bin}${delimiter}${path}`;
  return {
    keep({ id, artifact, files }) {
      const folder = join(bin, "runs", repo, String(id), artifact);
      mkdirSync(folder, { recursive: true });
      for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    },
  };
}
