#!/usr/bin/env python3
"""Static files plus JSON write-back for the workshop editor."""
from __future__ import annotations

import argparse
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
ALLOWED_DIRS = {"levels", "scenes"}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_PUT(self) -> None:
        dest = self._project_json_path()
        if dest is None:
            self.send_error(403, "only levels/*.json and scenes/*.json")
            return
        length = int(self.headers.get("Content-Length") or "0")
        body = self.rfile.read(length)
        if not body.strip():
            self.send_error(400, "empty body")
            return
        try:
            json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_error(400, "invalid json")
            return
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(dest.suffix + ".tmp")
        tmp.write_bytes(body)
        tmp.replace(dest)
        self.send_response(204)
        self.end_headers()

    def _project_json_path(self) -> Path | None:
        rel = unquote(urlparse(self.path).path).lstrip("/")
        dest = (ROOT / rel).resolve()
        try:
            dest.relative_to(ROOT)
        except ValueError:
            return None
        if dest.suffix != ".json" or dest.parent.name not in ALLOWED_DIRS:
            return None
        return dest


def main() -> None:
    parser = argparse.ArgumentParser(description="闭环光学台本地服务")
    parser.add_argument("port", nargs="?", type=int, default=8765)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print("Serving HTTP on 127.0.0.1 port %s (http://127.0.0.1:%s/) ..." % (args.port, args.port), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
