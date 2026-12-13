#!/usr/bin/env python3
"""Локальный HTTP-сервер для приложения «Самоучитель игры вслепую»."""

import http.server
import mimetypes
import os
import socketserver
import sys
from functools import partial

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


class BlindfoldHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        **MIME_OVERRIDES,
    }

    def guess_type(self, path):
        _, ext = os.path.splitext(path)
        ext_lower = ext.lower()
        if ext_lower in MIME_OVERRIDES:
            return MIME_OVERRIDES[ext_lower]
        guessed, _ = mimetypes.guess_type(path)
        return guessed or "application/octet-stream"

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format, *args):
        sys.stdout.write(f"[blindfold-chess] {self.address_string()} - {format % args}\n")


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    port = 8765
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            print(f"Некорректный порт: {sys.argv[1]}", file=sys.stderr)
            sys.exit(1)

    handler = partial(BlindfoldHandler, directory=BASE_DIR)
    with ReusableTCPServer(("127.0.0.1", port), handler) as httpd:
        print(f"Сервер запущен: http://127.0.0.1:{port}", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nОстановка сервера...", flush=True)
            httpd.shutdown()


if __name__ == "__main__":
    main()
