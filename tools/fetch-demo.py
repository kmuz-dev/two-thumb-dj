"""Download the demo songs and prepare them. Run from the project folder:

    .venv/bin/python tools/fetch-demo.py            (all 24 songs)
    .venv/bin/python tools/fetch-demo.py 67842      (only these track numbers)

The songs come from the FMA research dataset, whose full archive is very large.
This reads only the files it needs from inside that archive.
"""
import io
import json
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = "https://os.unil.cloud.switch.ch/fma/fma_full.zip"


class RemoteFile(io.RawIOBase):
    """A file on a web server that zipfile can jump around in."""

    def __init__(self, url):
        self.url, self.at = url, 0
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=60) as r:
            self.size = int(r.headers["Content-Length"])

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        self.at = offset + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, buf):
        end = min(self.at + len(buf), self.size) - 1
        if end < self.at:
            return 0
        ask = urllib.request.Request(self.url, headers={"Range": f"bytes={self.at}-{end}"})
        with urllib.request.urlopen(ask, timeout=120) as r:
            if r.status != 206:
                raise OSError("the server did not send the part we asked for")
            data = r.read()
        buf[: len(data)] = data
        self.at += len(data)
        return len(data)


def main(only):
    songs = json.loads((ROOT / "tools" / "demo-songs.json").read_text())
    if only:
        songs = [s for s in songs if s["id"].removeprefix("fma-") in only]
    if not songs:
        print("No demo song has that number. See tools/demo-songs.json.")
        return 1
    todo = [s for s in songs if not (ROOT / s["file"]).exists()]
    if todo:
        archive = zipfile.ZipFile(io.BufferedReader(RemoteFile(ARCHIVE), 1 << 20))
        for s in todo:
            n = int(s["id"].removeprefix("fma-"))
            out = ROOT / s["file"]
            out.parent.mkdir(exist_ok=True)
            part = out.with_suffix(".part")
            part.write_bytes(archive.read(f"fma_full/{n // 1000:03d}/{n:06d}.mp3"))
            part.rename(out)  # a half-finished download never looks finished
            print(f"downloaded {s['title']} ({out.stat().st_size / 1e6:.0f} MB)", flush=True)
    chosen = ROOT / "downloads" / "chosen.json"
    chosen.write_text(json.dumps([{**s, "file": str(ROOT / s["file"])} for s in songs]))
    return subprocess.run([sys.executable, str(ROOT / "tools" / "prepare.py"), "--list", str(chosen)]).returncode


if __name__ == "__main__":
    sys.exit(main(set(sys.argv[1:])))
