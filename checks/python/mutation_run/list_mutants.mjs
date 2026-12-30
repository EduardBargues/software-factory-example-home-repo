import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [packages, ...files] = process.argv.slice(2);
const entry = join(packages, "@stryker-mutator/instrumenter/dist/src/index.js");
const { Instrumenter } = await import(pathToFileURL(entry).href);
const quiet = { debug() {}, info() {}, warn() {}, error() {}, isDebugEnabled: () => false };
const { mutants } = await new Instrumenter(quiet).instrument(
  files.map((name) => ({ name, content: readFileSync(name, "utf-8"), mutate: true })),
  { ignorers: [], plugins: null, excludedMutations: [] },
);
const reported = ({ line, column }) => ({ line: line + 1, column: column + 1 });
const listed = mutants.map(({ fileName, mutatorName, location }) => ({
  fileName,
  mutatorName,
  location: { start: reported(location.start), end: reported(location.end) },
}));
process.stdout.write(JSON.stringify(listed));
