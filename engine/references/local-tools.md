# Optional PDF tools

Run `research-ppt --doctor` after installing the standalone package, or
`node scripts/render.cjs --doctor` in the engine source. The JSON includes
`tools` with local executable paths, arguments, versions or failure reasons.
Review paths before sharing the diagnosis.

| Variable | Executable | Enables |
| --- | --- | --- |
| `RESEARCH_PPT_PYTHON` | Python 3.8+ with PyMuPDF | Paper figures and proof text checks |
| `RESEARCH_PPT_SOFFICE` | LibreOffice soffice | PDF previews |
| `RESEARCH_PPT_PDFTOPPM` | Poppler pdftoppm | PNG gallery |

These variables are optional. Supply an absolute executable path as a single
value. Keep shell quotes outside the value and omit command flags. A configured
path takes priority over PATH. An invalid override is reported without trying
another installation. Remove it to restore automatic discovery.

Windows PowerShell

```powershell
$env:RESEARCH_PPT_PYTHON = 'C:\Research Tools\venv\Scripts\python.exe'
$env:RESEARCH_PPT_SOFFICE = 'C:\Program Files\LibreOffice\program\soffice.exe'
$env:RESEARCH_PPT_PDFTOPPM = 'C:\Research Tools\Poppler\bin\pdftoppm.exe'
research-ppt --doctor
```

Windows also supports `py.exe` and automatically supplies `-3` to that launcher.
Python packages must be installed in the selected interpreter.

macOS or Linux

```sh
export RESEARCH_PPT_PYTHON="$HOME/Research Tools/venv/bin/python3"
research-ppt --doctor
```

Without LibreOffice, omit `--preview`. Without Poppler, open the PDF manually.
Without PyMuPDF, omit `--paper` and inspect any proof PDF visually.
