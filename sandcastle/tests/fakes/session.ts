import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const keyMarker = (edge: "BEGIN" | "END", kind = "RSA"): string =>
  `-----${edge} ${kind} PRIVATE ${"KEY"}-----`;

export const toolResult = (content: string): string =>
  JSON.stringify({
    type: "user",
    message: { content: [{ type: "tool_result", content }] },
  });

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

const SECRETS = [
  "sk-ant-oat01-FAKEFAKE",
  "xoxb-0000000000-FAKEfakeFAKE",
  `ghp_${"F".repeat(36)}`,
  `github_pat_${"F".repeat(22)}`,
  `xapp-${"F".repeat(12)}`,
  `AKIA${"F".repeat(16)}`,
  `eyJ${"a".repeat(8)}.eyJ${"b".repeat(8)}.${"c".repeat(8)}`,
].join(" ");

const REDACTED_SECRETS =
  "<redacted:anthropic> <redacted:slack> <redacted:github> <redacted:github> <redacted:slack> <redacted:aws> <redacted:jwt>";

const NOT_OBJECTS = ["null", "5", '"text"', '[{"toolUseResult":1}]'];

const withSecrets = (secrets: string) => ({
  content: [
    "plain",
    { type: "tool_result", content: secrets, signature: "kept" },
    { type: "thinking", thinking: "", signature: "EqQBCkYIBxgCKkB" },
  ],
});

export const SESSION_WITH_SECRETS = [
  JSON.stringify({
    type: "user",
    message: withSecrets(SECRETS),
    toolUseResult: { stdout: SECRETS },
  }),
  JSON.stringify({ type: "user", tool_use_result: { stdout: SECRETS } }),
  "not json",
  ...NOT_OBJECTS,
].join("\n");

export const SECRETS_REDACTED = [
  JSON.stringify({
    type: "user",
    message: {
      content: [
        "plain",
        { type: "tool_result", content: REDACTED_SECRETS, signature: "kept" },
        { type: "thinking", thinking: "" },
      ],
    },
  }),
  JSON.stringify({ type: "user" }),
  "not json",
  ...NOT_OBJECTS,
].join("\n");

const modelMessage = (id: string, input: number, output: number): string =>
  JSON.stringify({
    type: "assistant",
    message: {
      id,
      usage: {
        input_tokens: input,
        output_tokens: output,
        cache_read_input_tokens: 10,
      },
    },
  });

const MODEL_MESSAGES = [
  modelMessage("a", 5, 1),
  modelMessage("a", 5, 7),
  modelMessage("b", 3, 2),
  "not json",
  '{"type":"user"}',
  '{"type":"user","message":{"id":"u","usage":{"input_tokens":1000}}}',
  '{"type":"assistant","message":{"usage":{"input_tokens":1000}}}',
];

export const USAGE_IN_SESSIONS = [
  [
    "each model message counted once",
    [...MODEL_MESSAGES, '{"costUSD":0.25}', '{"costUSD":0.5}'].join("\n"),
    {
      tokens: { input: 8, output: 9, cache_read: 20, cache_creation: 0 },
      cost_usd: 0.75,
    },
  ],
  [
    "the figures of its result",
    [
      ...MODEL_MESSAGES,
      '{"costUSD":0.25}',
      JSON.stringify({
        type: "result",
        total_cost_usd: 1.5,
        usage: {
          input_tokens: 100,
          output_tokens: 50,
          cache_read_input_tokens: 1,
          cache_creation_input_tokens: 2,
        },
      }),
      '{"type":"user","total_cost_usd":9,"usage":{"input_tokens":9}}',
      '{"type":"result"}',
    ].join("\n"),
    {
      tokens: { input: 100, output: 50, cache_read: 1, cache_creation: 2 },
      cost_usd: 1.5,
    },
  ],
  ["no figures", '{"type":"user"}', {}],
  [
    "only its cost, when its figures are not objects",
    [
      "null",
      "5",
      "[]",
      '{"type":"assistant","message":{"id":"x","usage":[]}}',
      '{"type":"assistant","message":{"id":"y","usage":7}}',
      '{"type":"result","usage":[]}',
      '{"costUSD":0.5}',
    ].join("\n"),
    { cost_usd: 0.5 },
  ],
] as const;
