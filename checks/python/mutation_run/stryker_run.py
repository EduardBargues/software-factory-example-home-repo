import json
import subprocess
from pathlib import Path

from checks.python.mutation_run.broken_copy import Stopped

STRYKER = "node_modules/@stryker-mutator/core/bin/stryker.js"
TESTS_FAILED = "There were failed tests in the initial test run"


def run_stryker(engine: Path, mutate: list[str], report: Path) -> Stopped | None:
    config = report.with_name("stryker.json")
    options = {
        "testRunner": "tap",
        "plugins": ["@stryker-mutator/tap-runner"],
        "tap": {
            "testFiles": ["**/*.test.ts"],
            "nodeArgs": ["--test-reporter=tap", "-r", "{{hookFile}}", "{{testFile}}"],
        },
        "mutate": mutate,
        "inPlace": True,
        "tempDirName": str(report.with_name("stryker")),
        "reporters": ["json"],
        "jsonReporter": {"fileName": str(report)},
        "allowConsoleColors": False,
    }
    config.write_text(json.dumps(options), encoding="utf-8")
    run = subprocess.run(
        ["node", STRYKER, "run", str(config)],
        cwd=engine,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        check=False,
    )
    if run.returncode != 0:
        return Stopped("StrykerJS", run.stdout, by_the_tests=TESTS_FAILED in run.stdout)

    return None
