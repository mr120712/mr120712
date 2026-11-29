# @polsia:user-owned — public-hostname auth for the bridge. Caddy stamps
# x-bridge-public on internet traffic; those requests need BRIDGE_PUBLIC_API_KEY.
# Internal docker callers (ARTEX) never carry the marker and stay keyless.
from typing import Any

from fastapi.testclient import TestClient

from bridge.app import build_app
from tests.test_messages_api import FakeAdapter

KEY = "s3cret-public-key"
BODY: dict[str, Any] = {
    "model": "claude-haiku-4-5",
    "max_tokens": 64,
    "messages": [{"role": "user", "content": "Ping?"}],
}
PUBLIC = {"x-bridge-public": "1"}


def _client(key: str | None) -> tuple[TestClient, FakeAdapter]:
    adapter = FakeAdapter()
    return TestClient(build_app(adapter=adapter, public_api_key=key)), adapter


def test_internal_request_needs_no_key() -> None:
    client, adapter = _client(KEY)
    res = client.post("/v1/messages", json=BODY, headers={"x-api-key": "dummy-bridge-key"})
    assert res.status_code == 200, res.text
    assert len(adapter.calls) == 1


def test_public_request_with_x_api_key_is_served() -> None:
    client, adapter = _client(KEY)
    res = client.post("/v1/messages", json=BODY, headers={**PUBLIC, "x-api-key": KEY})
    assert res.status_code == 200, res.text
    assert len(adapter.calls) == 1


def test_public_request_with_bearer_is_served() -> None:
    client, _ = _client(KEY)
    res = client.post(
        "/v1/messages", json=BODY, headers={**PUBLIC, "authorization": f"Bearer {KEY}"}
    )
    assert res.status_code == 200, res.text


def test_public_request_with_wrong_or_missing_key_is_401() -> None:
    client, adapter = _client(KEY)
    for headers in ({**PUBLIC, "x-api-key": "nope"}, PUBLIC):
        res = client.post("/v1/messages", json=BODY, headers=headers)
        assert res.status_code == 401
        assert res.json()["error"]["type"] == "authentication_error"
    assert adapter.calls == []


def test_public_request_refused_when_no_key_configured() -> None:
    client, adapter = _client(None)
    res = client.post("/v1/messages", json=BODY, headers={**PUBLIC, "x-api-key": ""})
    assert res.status_code == 403
    assert adapter.calls == []


def test_public_health_stays_open() -> None:
    client, _ = _client(None)
    assert client.get("/health", headers=PUBLIC).status_code == 200
