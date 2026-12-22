import { readFileSync, writeFileSync } from "node:fs";
import { renderTicketIndex, TICKET_INDEX_FIELDS, TICKET_INDEX_LIMIT } from "./ticket-index.ts";

const USAGE =
  "usage: ticket-index-cli.ts fields | render <issue-number> <gh-issue-list-json-file> <out-file>";

const [command, self, listFile, outFile] = process.argv.slice(2);

if (command === "fields") {
  process.stdout.write(`${TICKET_INDEX_FIELDS} ${TICKET_INDEX_LIMIT}\n`);
} else if (command === "render" && self && /^\d+$/.test(self) && listFile && outFile) {
  const raw: unknown = JSON.parse(readFileSync(listFile, "utf8"));
  writeFileSync(outFile, renderTicketIndex(raw, Number(self), new Date()), "utf8");
} else {
  console.error(USAGE);
  process.exit(2);
}
