import httpx
import pytest

from municipal_intel.adapters.connectors.http import PoliteHttpClient, user_agent


class _Clock:
    def __init__(self):
        self.now = 0.0
        self.sleeps: list[float] = []

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


def _client(handler, clock, **kwargs) -> PoliteHttpClient:
    return PoliteHttpClient(
        transport=httpx.MockTransport(handler),
        sleep=clock.sleep,
        monotonic=clock.monotonic,
        **kwargs,
    )


def test_identifies_itself_and_spaces_requests_one_second_apart():
    seen = []
    clock = _Clock()
    client = _client(lambda request: seen.append(request) or httpx.Response(200), clock)

    for _ in range(3):
        client.get("https://example.gov/data")

    assert all(request.headers["User-Agent"] == user_agent() for request in seen)
    assert "contact:" in user_agent()
    assert clock.sleeps == [1.0, 1.0]


def test_backs_off_on_429_honouring_retry_after_then_succeeds():
    responses = iter([httpx.Response(429, headers={"Retry-After": "7"}), httpx.Response(503), httpx.Response(200)])
    clock = _Clock()
    client = _client(lambda request: next(responses), clock, min_interval_seconds=0.0)

    assert client.get("https://example.gov/data").status_code == 200
    assert clock.sleeps == [7.0, 4.0]  # Retry-After, then exponential backoff (2 * 2**1)


def test_gives_up_after_max_retries_and_returns_last_response():
    clock = _Clock()
    client = _client(lambda request: httpx.Response(503), clock, min_interval_seconds=0.0, max_retries=2)

    assert client.get("https://example.gov/data").status_code == 503
    assert len(clock.sleeps) == 2


def test_refuses_plain_http():
    client = _client(lambda request: httpx.Response(200), _Clock())

    with pytest.raises(ValueError, match="non-HTTPS"):
        client.get("http://example.gov/data")
