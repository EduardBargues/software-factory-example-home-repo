import pytest

from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario

COMMENTED = {"a.py": "# one\n# two\nvalue = 1\n", "clean.py": "value = 2\n"}
SHA = "11d5960a326750d5838078e36cf38b85af677262"

CASES = [
    ("shell quoted heredoc", "a.sh", "cat <<'EOF'\n# not\nEOF\n# real\n", [4]),
    ("shell unquoted heredoc", "a.sh", "cat <<EOF\n# not $X\nEOF\n", []),
    ("shell dash heredoc", "a.sh", "cat <<-EOF\n\t# not\n\tEOF\n# real\n", [4]),
    ("shell double-quoted heredoc", "a.sh", 'cat <<"END"\n# not\nEND\n', []),
    ("shell spaced heredoc", "a.sh", "cat << EOF\n# not\nEOF\n# real\n", [4]),
    ("shell terminator in body", "a.sh", "cat <<EOF\nEOFX # not\n# not\nEOF\n# real\n", [5]),
    ("shell comment on the opener", "a.sh", "cat <<EOF # real\n# not\nEOF\n", [1]),
    ("shell quoted opener comment", "a.sh", "cat <<'EOF' # real\n# not\nEOF\n", [1]),
    ("shell two heredocs", "a.sh", "f <<A 3<<B\n# not\nA\n# not\nB\n# real\n", [6]),
    ("shell opener in a string", "a.sh", 'echo "use <<EOF"\n# real\n', [2]),
    ("shell opener word twice", "a.sh", "cat <<EOF > EOF.txt\n# not\nEOF\n# real\n", [4]),
    ("shell here-string", "a.sh", 'cat <<< "a # b"\n# real\n', [2]),
    ("shell arithmetic shift", "a.sh", "x=$(( 1 << 2 )) # real\n", [1]),
    ("shell expansions", "a.sh", 'x="${y#*=}"; n=${#arr[@]}\nz=${p##*/} # real\n', [2]),
    ("shell escaped quote", "a.sh", "[[ $v == \\'*\\' ]] && v=1\n# real\n", [2]),
    ("shell multi-line string", "a.sh", 'echo "a\n# not\nb"\n# real\n', [4]),
    (
        "shell # in a [[ =~ ]] regex",
        "a.sh",
        'first="## Request"\n[[ "$first" =~ ^(#{1,6}[[:space:]]*)?Request ]] && echo ok\n',
        [],
    ),
    ("shell comment after a [[ =~ ]] regex", "a.sh", "[[ $a =~ ^(#|x) ]] && b=1 # real\n", [1]),
    ("shell regex with a spaced group", "a.sh", "[[ $a =~ (a #b) ]] # real\n", [1]),
    ("shell =~ in a string", "a.sh", 'echo "x =~ y" # real\n', [1]),
    ("shell shebang", "a.sh", "#!/usr/bin/env bash\necho hi\n", []),
    ("shell script by shebang", "run", "#!/bin/sh\n# real\n", [2]),
    ("yaml quoted", "a.yml", "a: \"x # y\"\nb: 'x # y'\nc: x#y\nd: 1 # real\n", [4]),
    ("yaml literal block", "a.yml", "p: |\n  # markdown heading\n  text\n# real\n", [4]),
    ("yaml run block", "a.yml", 'run: |\n  # real\n  echo "#1"\n', [2]),
    (
        "yaml run in a step",
        "w.yaml",
        "steps:\n  - run: |\n      echo hi # real\n    env:\n      A: 1 # real\n",
        [3, 5],
    ),
    ("yaml run heredoc", "a.yml", "run: |\n  cat <<EOF\n  # not\n  EOF\n  # real\n", [5]),
    ("yaml script block", "a.yml", "script: |\n  // real\n  const a = '// no';\n", [2]),
    ("yaml folded run", "a.yml", "run: >-\n  echo # real\n", [2]),
    ("yaml empty run block", "a.yml", "run: |\n# real\n", [2]),
    (
        "yaml version after a sha pin",
        "w.yml",
        f"steps:\n  - uses: actions/checkout@{SHA} # v4\n    uses: a/b/c@{SHA}  #v1.2.3\n",
        [],
    ),
    ("yaml version after a tag pin", "w.yml", "- uses: actions/checkout@v4 # v4\n", [1]),
    ("yaml sha pin with prose", "w.yml", f"- uses: a/b@{SHA} # v4 pinned for X\n", [1]),
    ("yaml sha pin with a non-version", "w.yml", f"- uses: a/b@{SHA} # latest\n", [1]),
    ("yaml version off a uses line", "w.yml", "image: x # v4\n", [1]),
    ("yaml sha pin in a run block", "w.yml", f"run: |\n  echo uses: a/b@{SHA} # v4\n", [2]),
    ("toml quoted", "a.toml", "a = \"x # y\"\nb = 'x # y'\nc = 1 # real\n", [3]),
    ("toml multi-line string", "a.toml", 'a = """\n# not\n"""\n# real\n', [4]),
    ("js strings", "a.mjs", "const a = \"// no\", b = '/* no */';\n// real\n", [2]),
    ("js template", "a.js", 'const t = `x // no ${ "//" } /* no */`;\n', []),
    ("js nested template", "a.js", "const t = `a ${ `b // no` } c`; // real\n", [1]),
    (
        "js regex",
        "a.js",
        "const r = /\\/\\/+/g;\nconst s = /[/*]/;\nx = a / b; // real\n",
        [3],
    ),
    ("js url in regex", "a.js", "if (/^https?:\\/\\//.test(u)) go();\n", []),
    ("js jsdoc", "a.js", "/**\n * Doc.\n */\nfunction f() {}\n", [1]),
    ("js shebang", "a.mjs", "#!/usr/bin/env node\nx();\n", []),
    ("node script by shebang", "tool", "#!/usr/bin/env node\n// real\n", [2]),
    ("ts generics", "a.ts", "function f<T>(x: T): T {\n  return x; // real\n}\n", [2]),
    ("ts template", "a.ts", "const t: string = `a // no /* no */ ${b}`;\n", []),
    ("ts comment in interpolation", "a.ts", "const t = `a ${b /* real */}`;\n", [1]),
    ("ts regex", "a.ts", "const r: RegExp = /\\/\\*/g; // real\n", [1]),
    ("ts private field", "a.ts", "class A {\n  #x = 1;\n}\n", []),
    ("ts block comment", "a.ts", "/* one\n two */\nlet a = 1; /* real */\n", [1, 3]),
    ("ts shebang", "a.ts", "#!/usr/bin/env node\nexport {};\n", []),
    ("hcl", "main.tf", '# a\n// b\n/* c\n d */\nx = "# no // no"\n', [1, 2, 3]),
    ("ini", "pip.conf", "[global]\n# a\n  ; b\nindex-url = https://x/#y ;z\n", [2, 3]),
    ("editorconfig", ".editorconfig", "# a\n; b\nroot = true\n", [1, 2]),
    ("gitignore", ".gitignore", "# a\nnode_modules/\n  # b\nfile#name\n", [1, 3]),
    ("env example", ".env.example", "# a\nA=1\n", [1]),
]


@pytest.mark.parametrize(
    ("path", "text", "lines"),
    [case[1:] for case in CASES],
    ids=[case[0] for case in CASES],
)
def test_when_a_file_is_scanned(scenario: Scenario, path: str, text: str, lines: list[int]) -> None:
    given.a_repo_with_an_empty_baseline(scenario, files={path: text})
    when.the_check_runs(scenario)
    then.the_comments_were_on(scenario, path=path, lines=lines)


@pytest.mark.parametrize(
    ("path", "text"),
    [
        ("a.ts", "// @ts-expect-error\nlet a: number = 'x';\n"),
        ("a.ts", "// biome-ignore lint/style/useConst: the reason Biome requires\nlet a = 1;\n"),
        ("a.ts", "// Stryker disable next-line all: a reworded log message\nlog('hi');\n"),
        ("a.ts", "// Stryker disable next-line StringLiteral, Regex: the text is noise\nf('x');\n"),
        ("a.ts", "// Stryker disable next-line all:noise\nlog('hi');\n"),
        ("a.ts", "/* oxlint-disable */\n"),
        ("a.mjs", "// eslint-disable-next-line no-console\n"),
        ("a.sh", "# shellcheck disable=SC2086\necho $x\n"),
        ("a.yml", "on: push  # zizmor: ignore[dangerous-triggers]\n"),
        ("a.yml", "key: abc  # gitleaks:allow\n"),
        ("a.sh", "# SPDX-License-Identifier: MIT\n"),
    ],
)
def test_when_a_directive_is_in_another_language(scenario: Scenario, path: str, text: str) -> None:
    given.a_repo_with_an_empty_baseline(scenario, files={path: text})
    when.the_check_runs(scenario)
    then.the_comments_were_on(scenario, path=path, lines=[])


@pytest.mark.parametrize(
    ("path", "text"),
    [
        ("a.ts", "// @ts-expect-error the types are wrong\n"),
        ("a.ts", "// @ts-ignore\n"),
        ("a.ts", "// Stryker disable next-line all\nlog('hi');\n"),
        ("a.ts", "// Stryker disable next-line all:\nlog('hi');\n"),
        ("a.ts", "// Stryker disable next-line all: noise // more prose\nlog('hi');\n"),
        ("a.ts", "// Stryker disable next-line all of them: noise\nlog('hi');\n"),
        ("a.ts", "// Stryker disable all: the whole file is noise\nlog('hi');\n"),
        ("a.ts", "// Stryker  disable next-line all: noise\nlog('hi');\n"),
        ("a.ts", "// Stryker disable next-line Foo_Bar: noise\nlog('hi');\n"),
        ("a.ts", "// because Stryker disable next-line all: noise\nlog('hi');\n"),
        ("a.ts", "//   Stryker disable next-line all: noise\nlog('hi');\n"),
        ("a.ts", "/* Stryker disable next-line all: noise\n   and more prose */\nlog('hi');\n"),
        ("a.sh", "# Stryker disable next-line all: Stryker never reads shell\necho hi\n"),
        ("a.sh", "# shellcheck disable=SC2086 quoting is fine here\n"),
    ],
)
def test_when_a_directive_in_another_language_carries_prose(
    scenario: Scenario, path: str, text: str
) -> None:
    given.a_repo_with_an_empty_baseline(scenario, files={path: text})
    when.the_check_runs(scenario)
    then.the_comments_were_on(scenario, path=path, lines=[1])


def test_when_every_language_is_adopted(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario,
        files={
            "a.py": "# one\n",
            "b.sh": "# one\n# two\n",
            "c.yml": "a: 1 # one\n",
            "d.ts": "/** one\n */\n// two\n",
            "e.tf": "# one\n",
            "README.md": "# Heading\n",
        },
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(
        scenario, counts={"a.py": 1, "b.sh": 2, "c.yml": 1, "d.ts": 2, "e.tf": 1}
    )


def test_a_comment_outside_python_is_listed_by_its_first_line(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="b.ts", text="/*\n  first\n  second\n*/\nlet x = 1;\n")
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["    NEW b.ts:1  /*\n\nHow to fix"])


def test_a_file_with_no_suffix_and_no_shebang_has_no_comments(scenario: Scenario) -> None:
    given.a_repo_with_an_empty_baseline(scenario, files={"LICENSE": "# not a comment\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_a_comment_the_lexer_leaves_blank_is_still_listed(scenario: Scenario) -> None:
    given.an_adopted_repo_with(scenario, files=COMMENTED)
    given.a_staged_edit(scenario, path="a.tf", text="/* see /* */\n")
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["    NEW a.tf:1  \n    NEW a.tf:1  /* see /* */\n"])
