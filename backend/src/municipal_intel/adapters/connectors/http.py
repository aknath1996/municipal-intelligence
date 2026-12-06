"""
Shared outbound HTTP client for public-sector data sources.

Every connector to a city/state system must use PoliteHttpClient so that we:
  * identify ourselves with a descriptive User-Agent and contact address
    (anonymous library user agents are a common reason scrapers get blocked);
  * never exceed one request per `min_interval_seconds` per source — Dallas
    OpenData's robots.txt sets `Crawl-delay: 1`, and we apply the same pace
    to TDLR, whose robots.txt sets none;
  * back off on 429/5xx, honouring Retry-After, instead of retrying hot;
  * only talk HTTPS with certificate verification (httpx default) and
    bounded timeouts.

See docs/ARCHITECTURE.md, "External Source Access Policy".
"""

import os
import threading
import time
from email.utils import parsedate_to_datetime
from typing import Optional

import httpx

DEFAULT_CONTACT = "admin@minlane.com"
USER_AGENT_TEMPLATE = "MunicipalIntelligence/0.1 (+https://minlane.com; contact: {contact})"
RETRYABLE_STATUS = {429, 500, 502, 503, 504}
MAX_BACKOFF_SECONDS = 120.0


def user_agent() -> str:
    return USER_AGENT_TEMPLATE.format(contact=os.environ.get("HTTP_CONTACT_EMAIL", DEFAULT_CONTACT))


def _retry_after_seconds(response: httpx.Response) -> Optional[float]:
    value = response.headers.get("Retry-After")
    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        pass
    try:
        return max(0.0, parsedate_to_datetime(value).timestamp() - time.time())
    except (TypeError, ValueError):
        return None


class PoliteHttpClient:
    """Rate-limited, retrying, self-identifying wrapper around httpx.Client."""

    def __init__(
        self,
        min_interval_seconds: float = 1.0,
        max_retries: int = 4,
        backoff_base_seconds: float = 2.0,
        timeout_seconds: float = 30.0,
        transport: Optional[httpx.BaseTransport] = None,
        sleep=time.sleep,
        monotonic=time.monotonic,
    ):
        self._client = httpx.Client(
            timeout=timeout_seconds,
            follow_redirects=True,
            headers={"User-Agent": user_agent(), "Accept-Encoding": "gzip, deflate"},
            transport=transport,
        )
        self.min_interval_seconds = min_interval_seconds
        self.max_retries = max_retries
        self.backoff_base_seconds = backoff_base_seconds
        self._sleep = sleep
        self._monotonic = monotonic
        self._lock = threading.Lock()
        self._next_request_at = 0.0

    def _wait_for_slot(self) -> None:
        with self._lock:
            now = self._monotonic()
            if now < self._next_request_at:
                self._sleep(self._next_request_at - now)
                now = self._next_request_at
            self._next_request_at = now + self.min_interval_seconds

    def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        if not url.startswith("https://"):
            raise ValueError(f"Refusing non-HTTPS request to {url}")

        attempt = 0
        while True:
            self._wait_for_slot()
            try:
                response = self._client.request(method, url, **kwargs)
            except httpx.TransportError:
                if attempt >= self.max_retries:
                    raise
                delay = None
            else:
                if response.status_code not in RETRYABLE_STATUS or attempt >= self.max_retries:
                    return response
                delay = _retry_after_seconds(response)

            backoff = self.backoff_base_seconds * (2**attempt)
            self._sleep(min(MAX_BACKOFF_SECONDS, delay if delay is not None else backoff))
            attempt += 1

    def get(self, url: str, **kwargs) -> httpx.Response:
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs) -> httpx.Response:
        return self.request("POST", url, **kwargs)

    def close(self) -> None:
        self._client.close()
