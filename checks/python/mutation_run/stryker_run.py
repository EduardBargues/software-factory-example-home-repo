import json
import subprocess
from pathlib import Path

from checks.python.mutation_run.broken_copy import Stopped

STRYKER = "node_modules/@stryker-mutator/core/bin/stryker.js"
TESTS_FAILED = "There were failed tests in the initial test run"


def run_stryker(engine: Path, mutate: list[str], report: Path) -> Stopped | None:
    config = report.with_name("stryker.json")  # pragma: no mutate
    options = {
        "testRunner": "tap",  # pragma: no mutate
        "plugins": ["@stryker-mutator/tap-runner"],  # pragma: no mutate
        "tap": {  # pragma: no mutate
            "testFiles": ["**/*.test.ts"],
            "nodeArgs": ["--test-reporter=tap", "-r", "{{hookFile}}", "{{testFile}}"],
        },
        "mutate": mutate,
        "inPlace": True,  # pragma: no mutate
        "tempDirName": str(report.with_name("stryker")),  # pragma: no mutate
        "reporters": ["json"],  # pragma: no mutate
        "jsonReporter": {"fileName": str(report)},
        "allowConsoleColors": False,  # pragma: no mutate
    }
    config.write_bytes(json.dumps(options).encode())
    run = subprocess.run(
        ["node", STRYKER, "run", str(config)],
        cwd=engine,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",  # pragma: no mutate
        check=False,  # pragma: no mutate
    )
    if run.returncode != 0:
        return Stopped("StrykerJS", run.stdout, by_the_tests=TESTS_FAILED in run.stdout)
    return None
