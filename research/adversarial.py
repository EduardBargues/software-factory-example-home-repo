"""Throwaway adversarial fixtures for issue #45. Each case: (lang, source,
expected {line: kind}). Run: python adversarial.py"""

from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from comment_detect_proto import APPROACHES  # noqa: E402

CASES: list[tuple[str, str, str, dict[int, str]]] = [
    ("sh heredoc quoted", "shell", "cat <<'EOF'\n# not a comment\nEOF\n# real\n", {4: "comment"}),
    ("sh heredoc unquoted", "shell", "cat <<EOF\n# not a comment $X\nEOF\n", {}),
    ("sh heredoc dash", "shell", "cat <<-EOF\n\t# not\n\tEOF\n# real\n", {4: "comment"}),
    ("sh heredoc dquoted", "shell", 'cat <<"END"\n# not\nEND\n', {}),
    ("sh heredoc space", "shell", "cat << EOF\n# not\nEOF\n# real\n", {4: "comment"}),
    ("sh heredoc word in body", "shell", "cat <<EOF\nEOFX # not\n# not\nEOF\n# real\n", {5: "comment"}),
    ("sh herestring", "shell", "cat <<< \"a # b\"\n# real\n", {2: "comment"}),
    ("sh param expansions", "shell", 'x="${y#*=}"; n=${#arr[@]}\nz=${p##*/} # real\n', {2: "comment"}),
    ("sh escaped quote", "shell", "[[ $v == \\'*\\' ]] && v=1\n# real\n", {2: "comment"}),
    ("sh multiline string", "shell", 'echo "a\n# not\nb"\n# real\n', {4: "comment"}),
    ("sh shebang", "shell", "#!/usr/bin/env bash\necho hi\n", {1: "exempt"}),
    ("sh shellcheck directive", "shell", "# shellcheck disable=SC2086\necho $x\n", {1: "comment"}),
    ("yaml quoted", "yaml", "a: \"x # y\"\nb: 'x # y'\nc: x#y\nd: 1 # real\n", {4: "comment"}),
    ("yaml block literal", "yaml", "p: |\n  # markdown heading\n  text\n# real\n", {4: "comment"}),
    ("yaml run block", "yaml", "run: |\n  # shell comment\n  echo \"#1\"\n", {2: "comment"}),
    ("toml quoted", "toml", "a = \"x # y\"\nb = 'x # y'\nc = 1 # real\n", {3: "comment"}),
    ("toml multiline", "toml", 'a = """\n# not\n"""\n# real\n', {4: "comment"}),
    ("js strings", "js", "const a = \"// no\", b = '/* no */';\n// real\n", {2: "comment"}),
    ("js template", "js", "const t = `x // no ${ \"//\" } /* no */`;\n", {}),
    ("js template nested", "js", "const t = `a ${ `b // no` } c`; // real\n", {1: "comment"}),
    ("js regex", "js", "const r = /\\/\\/+/g;\nconst s = /[/*]/;\nx = a / b; // real\n", {3: "comment"}),
    ("js url in regex", "js", "if (/^https?:\\/\\//.test(u)) go();\n", {}),
    ("js jsdoc", "js", "/**\n * Doc.\n */\nfunction f() {}\n", {1: "comment", 2: "comment", 3: "comment"}),
    ("js shebang", "js", "#!/usr/bin/env node\nx();\n", {1: "exempt"}),
    ("js directives", "js", "// eslint-disable-next-line no-x\n// biome-ignore lint: y\n/* oxlint-disable */\n",
     {1: "exempt", 2: "exempt", 3: "exempt"}),
    ("py docstrings", "python", 'def f():\n    """Doc."""\n    x = """\nnot doc\n"""\n', {2: "docstring"}),
    ("py string hash", "python", 's = "# no"\nt = f"{a}#{b}"  # real\n', {2: "comment"}),
    ("py directives", "python", "import x  # noqa: F401\ny = z  # type: ignore[x]\nrun()  # nosec B603\n"
     "if a:  # pragma: no cover\n    pass\n", {1: "exempt", 2: "exempt", 3: "exempt", 4: "exempt"}),
    ("py spdx", "python", "# SPDX-License-Identifier: MIT\nx = 1\n", {1: "exempt"}),
    ("py call-arg triple string", "python", "f(\n    \"\"\"not a docstring\"\"\"\n)\n", {}),
    ("hcl", "hcl", "# a\n// b\n/* c */\nx = \"# no // no\"\n", {1: "comment", 2: "comment", 3: "comment"}),
]


def main() -> None:
    for name, fn in APPROACHES.items():
        fails = []
        t0 = time.perf_counter()
        for title, lang, src, expected in CASES:
            try:
                got = fn(src, lang)
            except Exception as e:  # noqa: BLE001
                got = {0: f"error {e}"}
            if got != expected:
                fails.append((title, expected, got))
        dt = (time.perf_counter() - t0) * 1000
        print(f"{name:11s} pass={len(CASES) - len(fails)}/{len(CASES)} ({dt:.1f}ms)")
        for title, exp, got in fails:
            print(f"   FAIL {title}: expected={exp} got={got}")


if __name__ == "__main__":
    main()
