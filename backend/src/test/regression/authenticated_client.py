from collections import Counter
import json
import secrets
from http.client import HTTPConnection
from http.cookies import SimpleCookie
from uuid import uuid4


class Client:
    def __init__(self, port):
        self.port = port
        self.counts = Counter()
        self.cookie = ""
        self.csrf = {}

    def __call__(self, method, path, body=None, status=200):
        connection = HTTPConnection("127.0.0.1", self.port, timeout=20)
        try:
            connection.request(method, "/api/" + path, None if body is None else json.dumps(body).encode(),
                               {"Content-Type": "application/json", "Cookie": self.cookie, **self.csrf})
            response = connection.getresponse()
            self.counts[response.status] += 1
            cookies = SimpleCookie()
            for key, value in response.getheaders():
                if key.lower() == "set-cookie":
                    cookies.load(value)
            if "JSESSIONID" in cookies:
                self.cookie = "JSESSIONID=" + cookies["JSESSIONID"].value
            raw = response.read()
            value = json.loads(raw) if raw else None
            if status is None:
                return response.status, value
            if response.status != status:
                raise AssertionError(f"{method} {path}: expected {status}, received {response.status}")
            return value
        finally:
            connection.close()

    def token(self):
        token = self("GET", "auth/csrf")
        self.csrf = {token["headerName"]: token["token"]}

    def signup(self):
        self.token()
        login = "u" + uuid4().hex[:12]
        secret = secrets.token_urlsafe(18)
        registration = dict(loginId=login, password=secret, passwordConfirm=secret, nickname="학습자")
        self("POST", "auth/register", registration, 201)
        anonymous = self.cookie
        self("POST", "auth/login", dict(loginId=login, password=secret))
        assert self.cookie and self.cookie != anonymous
        self.token()
        assert self("GET", "auth/me") == {"loginId": login, "nickname": "학습자"}
        self.login = login
        return registration
