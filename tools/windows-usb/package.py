"""Run python3 tools/windows-usb/package.py with KovaisBrewBackend alongside the frontend."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
FRONTEND = HERE.parents[1]
BACKEND = FRONTEND.parent / "KovaisBrewBackend"
OUTPUT = FRONTEND / "src/assets/Windows-USB.zip"

# Include only runtime files. Never bundle a developer's printer configuration.
FILES = {
    "START-HERE.txt": HERE,
    "Paper Settings.bat": HERE,
    "Start Printer.bat": HERE,
    "Check Printer.bat": HERE,
    "setup.js": HERE,
    "print-bridge/bridge.js": BACKEND,
    "print-bridge/windows/raw-print.ps1": BACKEND,
}


def package():
    contents = {
        name: (base / name).read_text(encoding="utf-8").replace("\n", "\r\n")
        for name, base in FILES.items()
    }
    with ZipFile(OUTPUT, "w") as archive:
        for name, text in contents.items():
            entry = ZipInfo(name)  # fixed timestamp, independent of source file mtimes
            entry.create_system = 0
            entry.external_attr = 0x20
            archive.writestr(entry, text, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    package()
