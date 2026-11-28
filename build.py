"""ブラウザで直接開ける単体 HTML と GitHub Pages 用 PWA を生成する。"""

from base64 import b64encode
import hashlib
from pathlib import Path
import re
from urllib.parse import quote


ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
ICON_NAMES = ("icon.svg", "icon-192.png", "icon-512.png", "favicon.ico")


def build():
    icons = {name: (SRC / "icons" / name).read_bytes() for name in ICON_NAMES}
    parts = {
        "ICON": "data:image/svg+xml," + quote(icons["icon.svg"].decode("utf-8").strip(), safe=""),
        "STYLE": (SRC / "style.css").read_text(encoding="utf-8").rstrip(),
        "CORE": (SRC / "core.js").read_text(encoding="utf-8").rstrip(),
        "APP": (SRC / "app.js").read_text(encoding="utf-8").rstrip(),
    }
    parts["HASHES"] = " ".join(
        "'sha256-" + b64encode(hashlib.sha256(parts[name].encode("utf-8")).digest()).decode("ascii") + "'"
        for name in ("CORE", "APP")
    )
    template = (SRC / "index.html").read_text(encoding="utf-8")
    html = re.sub(r"@@([A-Z]+)@@", lambda match: parts[match[1]], template).encode("utf-8")
    manifest = (SRC / "manifest.webmanifest").read_bytes()
    worker = (SRC / "sw.js").read_text(encoding="utf-8")
    files = {"index.html": html, "manifest.webmanifest": manifest, **icons}

    revision = hashlib.sha256(worker.encode("utf-8"))
    for name, data in files.items():
        revision.update(name.encode("utf-8"))
        revision.update(data)
    files["sw.js"] = worker.replace("@@VERSION@@", revision.hexdigest()[:16]).encode("utf-8")

    dist = ROOT / "dist"
    docs = ROOT / "docs"
    dist.mkdir(exist_ok=True)
    docs.mkdir(exist_ok=True)
    (dist / "photo-resize.html").write_bytes(html)
    for name, data in files.items():
        (docs / name).write_bytes(data)
    print("生成: dist/photo-resize.html と docs/ の PWA 一式")


if __name__ == "__main__":
    build()
