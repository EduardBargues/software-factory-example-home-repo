import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const records = read("index.html");
const map = read("map.html");

const legend =
  records.match(/<summary>What do these numbers mean\?<\/summary>([\s\S]*?)<\/details>/)?.[1] ?? "";

const policyOf = (page: string): string =>
  page.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)?.[1] ?? "";

test("the ticket records page and the factory map link to each other, and both are built", () => {
  assert.match(records, /<a href="map\.html">/);
  assert.match(map, /<a href="index\.html">/);
  assert.match(read("package.json"), /cp index\.html map\.html style\.css dist\//);
});

test("the factory map keeps the ticket records page's security policy, and connects nowhere", () => {
  assert.equal(policyOf(map), policyOf(records).replace(/connect-src [^;]*/, "connect-src 'none'"));
  assert.match(policyOf(map), /^default-src 'none'; script-src 'self'; style-src 'self';/);
  assert.doesNotMatch(map, /<style|\sstyle=|\son[a-z]+=|<script(?![^>]*\ssrc=)/);
  assert.doesNotMatch(map, /\s(?:src|href)="(?:[a-z]+:|\/\/)/i);
});

test("each page's script is built", () => {
  const { include } = JSON.parse(read("tsconfig.build.json")) as { include: string[] };
  const missing = [records, map]
    .map((page) => page.match(/<script[^>]*\ssrc="([^"]+)\.js"/)?.[1])
    .filter((script) => !include.includes(`${script}.ts`));
  assert.deepEqual(missing, []);
});

test("the factory map has a toggle between the cloud and the local diagram, cloud first", () => {
  assert.match(
    map,
    /<div id="views" role="group" aria-label="Factory">\s*<button id="view-cloud" type="button" aria-pressed="true">Cloud<\/button>\s*<button id="view-local" type="button" aria-pressed="false">Local<\/button>/,
  );
});

test("the ticket records page explains the success rate among what the numbers mean", () => {
  assert.match(
    legend,
    /<dt>Success rate<\/dt>\s*<dd>The share of a task's runs that gave a usable result: every run that is not a failed run\./,
  );
});

test("the ticket records page explains runs in flight among what the numbers mean", () => {
  const runsInFlight = legend.match(/<dt>Runs in flight<\/dt>\s*<dd>([^<]*)<\/dd>/)?.[1] ?? "";
  assert.match(
    runsInFlight,
    /^The most runs of the tickets picked that ran at the same moment, in each week shown, over every task and every repo picked\. A run counts in the week it ran\./,
  );
  assert.match(runsInFlight, /Local runs are never counted\./);
  assert.match(
    legend,
    /<dt>Weeks<\/dt>\s*<dd>[^<]*except for runs in flight, which go by when each run ran\./,
  );
});

test("the ticket records page explains the defect rate among what the numbers mean", () => {
  assert.match(
    legend,
    /<dt>Defect rate<\/dt>\s*<dd>The share of merged tickets that a later bug ticket names as its cause, with a line in its body such as <b>Caused by #12<\/b>/,
  );
});

test("the ticket records page connects only to GitHub's raw files and its API", () => {
  assert.match(
    policyOf(records),
    /connect-src https:\/\/raw\.githubusercontent\.com https:\/\/api\.github\.com;/,
  );
});
