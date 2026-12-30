import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";

type Folders = { checkout: string; home: string };

export type PublishText = (
  t: TestContext,
  textFor: (folders: Folders) => string,
) => Promise<{ isRefused: boolean }>;

const LOCAL_PATHS: readonly ((folders: Folders) => string)[] = [
  () => "/Users/ada/x",
  () => "in /home/ada/x",
  () => "`/private/x`",
  () => "'/var/folders/x",
  () => '"~/x',
  () => "(~/x)",
  () => "shop/.sandcastle/worktrees/x",
  ({ checkout }) => `in:${checkout}/x`,
  ({ home }) => `in:${home}/x`,
];

const HTML = ["<b>", "</b>", '<img src="x">', "<!-- x -->"];

const SAFE = [
  "src/Users/x",
  "src/home/x",
  "src/private/x",
  "src/var/folders/x",
  "src~/x",
  "/var/folder",
  "sandcastle/worktrees",
  "1 <2> 3 < b",
  "a > b",
  "<>",
];

export function testUnsafeTexts(
  publish: PublishText,
  { isHtmlRefused }: { isHtmlRefused: boolean },
): void {
  const unsafe = [
    ...LOCAL_PATHS,
    ...(isHtmlRefused ? HTML.map((html) => () => `an ${html} tag`) : []),
  ];
  for (const textFor of unsafe) {
    const name = textFor({ checkout: "<checkout>", home: "<home>" });
    test(`a text that holds ${name} isn't published`, async (t) => {
      assert.ok((await publish(t, textFor)).isRefused);
    });
  }

  test("a text that only looks like a local path or HTML is published", async (t) => {
    for (const text of SAFE) assert.ok(!(await publish(t, () => text)).isRefused, text);
  });
}
