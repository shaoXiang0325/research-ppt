"""Reproduce the note-check experiment in references/example.json using a trusted Scholar checkout."""
import argparse
import pathlib
import subprocess
import sys
import tempfile

SAMPLE = """---
type: source
project: sample
title: Sample note
zotero_key: TESTKEY2
linked_knowledge: []
paper_relationships: []
updated: 2026-12-25
---
# Sample note
## Claim
## Method
## Evidence
## Limitation
## Direct relevance to repo
## Relation to other papers
"""

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=pathlib.Path)
    checker = parser.parse_args().checkout / "skills/zotero-obsidian-bridge/scripts/verify_paper_notes.py"
    if not checker.is_file():
        parser.error("No Scholar note checker found at " + str(checker))
    with tempfile.TemporaryDirectory() as temp:
        for case, data, expected in (("A", SAMPLE, 0), ("B", SAMPLE.replace("## Evidence\n", ""), 1)):
            folder = pathlib.Path(temp) / case
            folder.mkdir()
            (folder / "test.md").write_text(data, encoding="utf-8")
            result = subprocess.run([sys.executable, "-I", "-B", str(checker.resolve()), "--papers-dir",
                                     str(folder), "--strict-missing-zotero-key", "--expected-zotero-keys",
                                     "TESTKEY2"], capture_output=True, text=True, timeout=30)
            print(case, "exit", result.returncode, result.stdout, result.stderr)
            expected_message = "checks passed" if case == "A" else "missing headings -> ## Evidence"
            if result.returncode != expected or expected_message not in result.stdout:
                raise SystemExit("Checker behavior differs from the sample. Review the current version.")

if __name__ == "__main__":
    main()
