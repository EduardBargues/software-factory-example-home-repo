import type { TestContext } from "node:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export type FakeGh = {
  keep: (run: { id: number; artifact: string; files: Record<string, string> }) => void;
  failNext: (message: string, halfWrittenFile?: string) => void;
  downloadedInto: () => string[];
};

const SCRIPT = `#!/bin/sh
if [ "$1 $2" = "auth git-credential" ]; then
  [ "$3" = "get" ] && printf 'username=x-access-token\\npassword=%s\\n' "$GH_TOKEN"
  exit 0
fi
if [ "$1 $2 $4 $6 $8" != "run download -R -n -D" ]; then
  echo "gh's fake has no answer for $*" >&2
  exit 2
fi
here="$(dirname "$0")"
echo "$9" >> "$here/downloads"
kept="$here/runs/$5/$3/$7"
for failure in "$here"/failures/*; do
  [ -d "$failure" ] || break
  mkdir -p "$9" && cp "$failure"/partial/* "$9" 2>/dev/null
  echo "error downloading $7: $(cat "$failure/message")" >&2
  rm -r "$failure"
  exit 1
done
if [ ! -d "$kept" ]; then
  echo "no artifact matches any of the names or patterns provided" >&2
  exit 1
fi
mkdir -p "$9"
for file in "$kept"/*; do
  if [ -e "$9/$(basename "$file")" ]; then
    echo "error downloading $7: error extracting zip archive: openat $(basename "$file"): file exists" >&2
    exit 1
  fi
  cp "$file" "$9"
done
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
  let failures = 0;
  return {
    failNext(message, halfWrittenFile) {
      const folder = join(bin, "failures", String(++failures));
      mkdirSync(join(folder, "partial"), { recursive: true });
      writeFileSync(join(folder, "message"), message);
      if (halfWrittenFile) {
        writeFileSync(join(folder, "partial", halfWrittenFile), "half a file");
      }
    },
    downloadedInto() {
      const log = join(bin, "downloads");
      return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
    },
    keep({ id, artifact, files }) {
      const folder = join(bin, "runs", repo, String(id), artifact);
      mkdirSync(folder, { recursive: true });
      for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    },
  };
}
