import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const keyMarker = (edge: "BEGIN" | "END", kind = "RSA"): string =>
  `-----${edge} ${kind} PRIVATE ${"KEY"}-----`;

export const toolResult = (content: string): string =>
  JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content }] } });

const KEY_TEXT = "MIIfake";
const START = `${keyMarker("BEGIN")}\n${KEY_TEXT}`;
const END = `${KEY_TEXT}\n${keyMarker("END")}`;
const NO_END = "a private key with no end marker";
const NO_START = "a private key with no start marker";

const twoTexts = JSON.stringify({
  type: "assistant",
  message: { content: [START, END].map((text) => ({ type: "text", text })) },
});

export const SESSIONS_WITH_PART_OF_A_KEY = [
  ["a private key with no beginning", toolResult(END), NO_START],
  ["a private key with no end", toolResult(START), NO_END],
  [
    "a private key split over two lines",
    [toolResult(START), toolResult("another event"), toolResult(END)].join("\n"),
    `${NO_END}, ${NO_START}`,
  ],
  ["a private key with two ends", toolResult(`${START}\n${END}\n${END}`), NO_START],
  ["a private key split over two texts of one line", twoTexts, `${NO_END}, ${NO_START}`],
] as const;

const OPEN_SSH_KEY = [keyMarker("BEGIN", "OPENSSH"), KEY_TEXT, keyMarker("END", "OPENSSH")].join(
  "\r\n",
);

export const SESSION_WITH_WHOLE_KEYS = [
  toolResult(`first\n${START}\n${END}\nthen\n${OPEN_SSH_KEY}\nlast`),
  toolResult("another event"),
].join("\n");

export const WHOLE_KEYS_REDACTED = [
  toolResult("first\n<redacted:private-key>\nthen\n<redacted:private-key>\nlast"),
  toolResult("another event"),
].join("\n");

export function assertOnlyTheSummaryIsKept(checkout: string): void {
  const folder = join(checkout, ".sandcastle", "logs");
  const files = readdirSync(folder);
  assert.deepEqual(
    files.map((name) => name.replace(/^run-.*\.json$/, "summary")),
    ["summary"],
  );
  const kept = files.map((name) => readFileSync(join(folder, name), "utf8")).join("\n");
  assert.ok(!kept.includes(KEY_TEXT) && !kept.includes("PRIVATE"), kept);
}
