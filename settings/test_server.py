import json
from pathlib import Path
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from server import Jellyfin, Store, handler

ITEM = "1" * 32
EPISODE = "2" * 32


class FakeJellyfin(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        token = self.headers.get("Authorization")
        status = 200
        if token not in ["viewer-one", "viewer-two", "blocked"]:
            status, body = 401, {}
        elif self.path == "/Users/Me":
            body = {"Id": token, "Policy": {"IsAdministrator": False}}
        elif token == "blocked":
            status, body = 403, {}
        else:
            body = {
                "Id": self.path.split("/")[-1].split("?")[0],
                "Type": "Episode" if EPISODE in self.path else "Movie",
            }
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def serve(handler_class):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler_class)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_port}"


def close(server):
    server.shutdown()
    server.server_close()


class SettingsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.jellyfin_server, cls.jellyfin_url = serve(FakeJellyfin)

    @classmethod
    def tearDownClass(cls):
        close(cls.jellyfin_server)

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / "offsets.sqlite"
        self.store = Store(self.db)
        self.jellyfin = Jellyfin(self.jellyfin_url)
        self.server, self.url = serve(handler(self.store, self.jellyfin))
        self.addCleanup(lambda: close(self.server))

    def call(self, method="GET", payload=None, token="viewer-one", item=ITEM, raw=None):
        data = (
            raw
            if raw is not None
            else json.dumps(payload).encode()
            if payload is not None
            else None
        )
        headers = {"Authorization": token} if token else {}
        request = Request(
            self.url + "/api/subtitle-offsets/" + item,
            data=data,
            method=method,
            headers=headers,
        )
        try:
            response = urlopen(request, timeout=5)
        except HTTPError as error:
            response = error
        with response:
            return response.status, json.load(response), response.headers

    def test_two_non_admin_users_share_saved_value_across_service_restart(self):
        self.assertEqual(self.call()[1], {"offset": None})
        self.assertEqual(self.call("PUT", {"offset": -2.5})[0], 200)
        close(self.server)
        self.store = Store(self.db)
        self.server, self.url = serve(handler(self.store, self.jellyfin))
        status, value, headers = self.call(token="viewer-two")
        self.assertEqual((status, value), (200, {"offset": -2.5}))
        self.assertEqual(headers["Cache-Control"], "no-store")

    def test_missing_and_expired_login_cannot_read_or_save(self):
        for token in [None, "expired-token"]:
            for method in ["GET", "PUT"]:
                with self.subTest(token=token, method=method):
                    self.assertEqual(
                        self.call(
                            method,
                            {"offset": 3} if method == "PUT" else None,
                            token=token,
                        )[0],
                        401,
                    )
        self.assertIsNone(self.store.get(ITEM))

    def test_user_without_item_access_cannot_read_or_save(self):
        for method in ["GET", "PUT"]:
            self.assertEqual(
                self.call(
                    method, {"offset": 3} if method == "PUT" else None, token="blocked"
                )[0],
                403,
            )
        self.assertIsNone(self.store.get(ITEM))

    def test_invalid_offsets_and_oversized_body_never_change_stored_value(self):
        self.call("PUT", {"offset": -1})
        for value in [
            True,
            "-1",
            None,
            [],
            float("nan"),
            float("inf"),
            -600.5,
            601,
            10**400,
        ]:
            with self.subTest(value=str(value)[:20]):
                self.assertEqual(self.call("PUT", {"offset": value})[0], 400)
        self.assertEqual(self.call("PUT", raw=b"{" + b" " * 1025)[0], 400)
        self.assertEqual(self.call("PUT", raw=b"not json")[0], 400)
        self.assertEqual(self.store.get(ITEM), -1)

    def test_reset_zero_is_persistent_and_items_remain_independent(self):
        self.call("PUT", {"offset": -4})
        self.call("PUT", {"offset": 2}, item=EPISODE, token="viewer-two")
        self.assertEqual(self.call("PUT", {"offset": 0})[1], {"offset": 0})
        self.assertEqual(self.call(token="viewer-two")[1], {"offset": 0})
        self.assertEqual(self.call(item=EPISODE)[1], {"offset": 2})

    def test_item_path_must_be_a_jellyfin_id(self):
        self.assertEqual(self.call(item="../Users")[0], 404)
        self.assertEqual(self.call(item="invalid")[0], 404)
        self.assertIsNone(self.store.get(ITEM))

    def test_jellyfin_unavailable_does_not_allow_writes(self):
        self.jellyfin.base = "http://127.0.0.1:1"
        self.assertEqual(self.call("PUT", {"offset": -2})[0], 502)
        self.assertIsNone(self.store.get(ITEM))


if __name__ == "__main__":
    unittest.main()
