"""Optional local OCR for verified bitmap legends without a PDF text layer."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time

# One CLI review runs in one Python process. Bound optional OCR across all its
# figures, leaving the remainder of the paper review timeout for PDF work.
_ocr_remaining = 60.0


def _tess_lines(output, width, height):
    """Combine adjacent TSV words on one line, excluding an initial bullet."""
    grouped = {}
    for line in output.splitlines()[1:5001]:
        fields = line.split("\t", 11)
        if len(fields) != 12 or fields[0] != '5' or not fields[11].strip('•·●—–- '):
            continue
        x, y, w, h = map(int, fields[6:10])
        grouped.setdefault(tuple(fields[1:5]), []).append(
            (x, y, x+w, y+h, float(fields[10])/100, fields[11]))
    for row in grouped.values():
        yield dict(text=" ".join(t[5] for t in row), confidence=min(t[4] for t in row),
                   box=[min(t[0] for t in row)/width, min(t[1] for t in row)/height,
                        max(t[2] for t in row)/width, max(t[3] for t in row)/height])


def recognize(file, width, height, mode):
    global _ocr_remaining
    engines = []
    if mode in ('auto', 'vision') and sys.platform == 'darwin' and Path('/usr/bin/swift').is_file():
        helper = Path(__file__).with_name('legend_vision.swift')
        engines.append(('vision', ['/usr/bin/swift', str(helper), str(file)]))
    if mode in ('auto', 'tesseract') and shutil.which('tesseract'):
        engines.append(('tesseract', ['tesseract', str(file), 'stdout', '-l', 'eng',
                                      '--psm', '11', 'tsv']))
    for method, cmd in engines:
        if _ocr_remaining < 1:
            break
        start = time.monotonic()
        try:
            data = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, timeout=min(45., _ocr_remaining),
                                  check=True).stdout
            if len(data) > 1_000_000:
                continue
            if method == 'vision':
                return method, json.loads(data)
            return method, list(_tess_lines(data.decode(), width, height))
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
        finally:
            _ocr_remaining -= time.monotonic() - start
    return 'none', []
