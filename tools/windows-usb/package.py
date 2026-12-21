"""Build the small printer kit or add a verified Windows x64 runtime for the café."""

import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
FRONTEND = HERE.parents[1]
BACKEND = FRONTEND.parent / "KovaisBrewBackend"
OUTPUT = FRONTEND / "src/assets/Windows-USB.zip"

# https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
NODE = "node-v24.24.0-win-x64"
NODE_ZIP_SHA256 = "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"

# Include only runtime files. Never bundle a developer's printer configuration.
FILES = {
    "START-HERE.txt": HERE,
    "Paper Settings.bat": HERE,
    "Start Printer.bat": HERE,
    "Check Printer.bat": HERE,
    "Get-Runtime.ps1": HERE,
    "Check Gap.bat": HERE,
    "gap-check.js": HERE,
    "setup.js": HERE,
    "print-bridge/bridge.js": BACKEND,
    "print-bridge/windows/raw-print.ps1": BACKEND,
}


def portable_files(source):
    data = source.read_bytes()
    if sha256(data).hexdigest() != NODE_ZIP_SHA256:
        raise ValueError(f"Expected the official {NODE}.zip. Check the file and version.")
    with ZipFile(BytesIO(data)) as runtime:
        return {
            "runtime/node.exe": runtime.read(f"{NODE}/node.exe"),
            "runtime/LICENSE": runtime.read(f"{NODE}/LICENSE"),
            "POS-site.txt": b"https://kovaisbrewcafe.com\r\n",
        }


def package(output=OUTPUT, portable=None):
    contents = {
        name: (base / name).read_text(encoding="utf-8").replace("\n", "\r\n")
        for name, base in FILES.items()
    }
    if portable is not None:
        if output.resolve() in (OUTPUT.resolve(), portable.resolve()):
            raise ValueError("Choose a separate output path for the portable kit.")
        contents.update(portable_files(portable))
    with ZipFile(output, "w") as archive:
        for name, content in contents.items():
            entry = ZipInfo(name)  # fixed timestamp, independent of source file mtimes
            entry.create_system = 0
            entry.external_attr = 0x20
            archive.writestr(entry, content, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--portable", type=Path, metavar="ZIP", help=f"Bundle {NODE}.zip and the café's billing address")
    parser.add_argument("--output", type=Path, default=OUTPUT, help="Destination ZIP. Required with --portable.")
    args = parser.parse_args()
    try:
        package(args.output, args.portable)
    except (ValueError, OSError) as error:
        parser.error(str(error))
