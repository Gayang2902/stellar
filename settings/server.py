"""Shared subtitle timing, authenticated with the configured Jellyfin server."""

import json
import math
import os
from pathlib import Path
import re
import sqlite3
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


class APIError(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


class Store:
    def __init__(self, path):
        self.path = str(path)
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("""CREATE TABLE IF NOT EXISTS subtitle_offsets (
                item_id TEXT PRIMARY KEY, seconds REAL NOT NULL,
                updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )""")

    def get(self, item_id):
        with closing(sqlite3.connect(self.path)) as db:
            row = db.execute(
                "SELECT seconds FROM subtitle_offsets WHERE item_id = ?", (item_id,)
            ).fetchone()
        return row[0] if row else None

    def save(self, item_id, seconds, user_id):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                """INSERT INTO subtitle_offsets(item_id, seconds, updated_by) VALUES (?, ?, ?)
                ON CONFLICT(item_id) DO UPDATE SET seconds=excluded.seconds,
                updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP""",
                (item_id, seconds, user_id),
            )


class Jellyfin:
    def __init__(self, base):
        self.base = base.rstrip("/")

    def get(self, path, authorization):
        try:
            with urlopen(
                Request(self.base + path, headers={"Authorization": authorization}),
                timeout=10,
            ) as response:
                return json.load(response)
        except HTTPError as error:
            error.close()
            if error.code in [400, 401]:
                raise APIError(401, "로그인이 필요합니다.") from None
            if error.code in [403, 404]:
                raise APIError(error.code, "이 작품에 접근할 수 없습니다.") from None
            raise APIError(502, "젤리핀에 연결하지 못했습니다.") from None
        except (URLError, TimeoutError, ValueError):
            raise APIError(502, "젤리핀에 연결하지 못했습니다.") from None

    def authorize(self, item_id, authorization):
        if not authorization:
            raise APIError(401, "로그인이 필요합니다.")
        user = self.get("/Users/Me", authorization)
        if not user.get("Id") or user.get("Policy", {}).get("IsDisabled"):
            raise APIError(401, "로그인이 필요합니다.")
        item = self.get(
            f"/Items/{item_id}?" + urlencode({"userId": user["Id"]}), authorization
        )
        if item.get("Type") not in ["Movie", "Episode"]:
            raise APIError(400, "영상 작품만 보정할 수 있습니다.")
        return user["Id"]


def handler(store, jellyfin):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass  # Credentials and request URLs never enter application logs.

        def respond(self, status, body):
            data = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            self.handle_offset(False)

        def do_PUT(self):
            self.handle_offset(True)

        def handle_offset(self, save):
            try:
                if self.path == "/health" and not save:
                    with closing(sqlite3.connect(store.path)) as db:
                        db.execute("SELECT 1 FROM subtitle_offsets LIMIT 1")
                    self.respond(200, {"ok": True})
                    return
                match = re.fullmatch(
                    r"/api/subtitle-offsets/([0-9a-fA-F]{32})", self.path
                )
                if not match:
                    raise APIError(404, "페이지를 찾을 수 없습니다.")
                item_id = match[1].lower()
                user_id = jellyfin.authorize(item_id, self.headers.get("Authorization"))
                if save:
                    try:
                        length = int(self.headers.get("Content-Length", "0"))
                        if not 0 < length <= 1024:
                            raise ValueError()
                        payload = json.loads(self.rfile.read(length))
                        seconds = payload.get("offset")
                        if (
                            type(seconds) not in [int, float]
                            or not math.isfinite(seconds)
                            or abs(seconds) > 600
                        ):
                            raise ValueError()
                    except (ValueError, AttributeError, OverflowError):
                        raise APIError(
                            400, "자막 보정값은 -600초에서 600초 사이여야 합니다."
                        ) from None
                    store.save(item_id, seconds, user_id)
                self.respond(200, {"offset": store.get(item_id)})
            except APIError as error:
                self.respond(error.status, {"message": error.message})
            except (sqlite3.Error, OSError):
                self.respond(
                    503, {"message": "자막 보정값을 저장하거나 불러오지 못했습니다."}
                )

    return Handler


if __name__ == "__main__":
    os.umask(0o077)
    store = Store(os.environ.get("SETTINGS_DB", "/state/subtitle-offsets.sqlite"))
    server = ThreadingHTTPServer(
        (
            os.environ.get("SETTINGS_HOST", "127.0.0.1"),
            int(os.environ.get("SETTINGS_PORT", "8921")),
        ),
        handler(store, Jellyfin(os.environ["JELLYFIN_URL"])),
    )
    server.serve_forever()
