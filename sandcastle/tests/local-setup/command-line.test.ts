import { test } from "node:test";
import assert from "node:assert/strict";
import { readLocalCommand } from "../../interface.ts";

for (const options of [[], ["--once"], ["--repo", "acme/shop"], ["--dry-run", "--once"]]) {
  test(`'${options.join(" ")}' starts the poller with those options`, () => {
    assert.deepEqual(readLocalCommand(options), {
      kind: "run",
      task: "poll",
      taskArguments: options,
    });
  });
}

for (const task of ["explore", "implement", "review", "retro", "poll"]) {
  test(`${task} gets its own arguments, unread`, () => {
    assert.deepEqual(readLocalCommand([task, "12", "--post"]), {
      kind: "run",
      task,
      taskArguments: ["12", "--post"],
    });
  });
}

for (const option of ["--setup", "--setup-only"]) {
  test(`${option} only sets up`, () => {
    assert.deepEqual(readLocalCommand([option]), { kind: "set-up-only" });
  });
}

for (const commandLine of [["-h"], ["--help"], ["explore", "--help"], ["--setup", "-h"]]) {
  test(`'${commandLine.join(" ")}' shows every command`, () => {
    const request = readLocalCommand(commandLine);
    assert.ok(request.kind === "help");
    for (const command of ["--once", "--setup", "explore N", "implement N", "review N", "retro N"])
      assert.ok(request.usage.includes(`./.sandcastle/start.sh ${command}`), command);
  });
}

for (const first of ["explor", "12", ""]) {
  test(`'${first}' is refused, naming the tasks there are`, () => {
    assert.deepEqual(readLocalCommand([first, "5"]), {
      kind: "refused",
      reason: `unknown task '${first}': name one of explore, implement, review, retro, poll`,
    });
  });
}

test("--setup with a task is refused instead of leaving the task out", () => {
  assert.deepEqual(readLocalCommand(["explore", "5", "--setup"]), {
    kind: "refused",
    reason: "--setup runs nothing: leave out 'explore 5'",
  });
});
