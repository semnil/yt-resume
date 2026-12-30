#!/usr/bin/env python3
"""Makes yt-resume-<version>.zip for the Chrome Web Store.

The same files give the same bytes: the order, the times and the modes in the
archive are fixed. With --list, prints the names it packs and makes nothing.
"""
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FILES = (
    "LICENSE",
    "_locales/en/messages.json",
    "_locales/ja/messages.json",
    "content.js",
    "icons/icon128.png",
    "icons/icon16.png",
    "icons/icon32.png",
    "icons/icon48.png",
    "manifest.json",
    "page-bridge.js",
    "popup.css",
    "popup.html",
    "popup.js",
    "resume.js",
)
# The earliest time a zip can hold.
TIME = (1980, 1, 1, 0, 0, 0)


def pack() -> Path:
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest.get("version_name") or manifest["version"]
    archive = ROOT / f"yt-resume-{version}.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as out:
        for name in FILES:
            entry = zipfile.ZipInfo(name, TIME)
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.external_attr = 0o644 << 16
            out.writestr(entry, (ROOT / name).read_bytes())
    return archive


def main() -> None:
    if sys.argv[1:] == ["--list"]:
        print("\n".join(FILES))
    elif len(sys.argv) > 1:
        sys.exit("usage: pack.py [--list]")
    else:
        print(pack().name)


if __name__ == "__main__":
    main()
