"""
TDLR TABS (Texas Architectural Barriers project registrations) connector.

Verified live on 2026-12-05:
  * The search UI at https://www.tdlr.texas.gov/TABS/Search is a jQuery
    DataTables grid backed by a server-side endpoint discovered in the
    page's `#project-search-url` element and `projectSearchJs` bundle:
        POST /TABS/Search/SearchProjects   (form-encoded DataTables params)
    It returns JSON: {"draw", "recordsTotal", "recordsFiltered", "data": [
    {ProjectId, ProjectNumber, ProjectName, ProjectStatus, ProjectCreatedOn,
    FacilityName, City, County, TypeOfWork, EstimatedCost, ...}]}.
    Filters used here: LocationCity (numeric id from the page's
    Lookup.CITIES — Dallas = 415), RegistrationDateBegin/End (MM/DD/YYYY).
  * Search rows carry no street address, so each candidate's public detail
    page (GET /TABS/Search/Project/{ProjectNumber}) is parsed for
    project facts, planned dates and organization names. Personal contact
    names and phone numbers on that page are deliberately NOT ingested.

TABS registrations are required for most commercial projects >= $50K and
are usually filed before the city building permit, so they are an
early-stage signal: rows are emitted with is_building_permit=False and
trade=None, and engine/permit_joiner.py raises EARLY_TDLR_REGISTRATION
leads for addresses with no city building permit yet.
"""

import html
import re
from datetime import date, datetime, timezone
from typing import Optional

import httpx

from municipal_intel.adapters.connectors.http import PoliteHttpClient
from municipal_intel.domain.errors import PortalError
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address

BASE_URL = "https://www.tdlr.texas.gov/TABS"
SEARCH_URL = f"{BASE_URL}/Search/SearchProjects"
DETAIL_URL = f"{BASE_URL}/Search/Project"

DALLAS_CITY_ID = 415

# From the TABS projectSearchJs bundle (verified 2026-12-05).
_STATUS_LABELS = {
    3001: "Inspection Completed",
    3002: "Inspection Process",
    3003: "Inspection Scheduled",
    3004: "Preliminary Plan Review",
    3005: "Miscellaneous",
    3006: "Preliminary Review Pending",
    3007: "Project Closed",
    3008: "Project Registered",
    3009: "Review Complete",
    3010: "Review Pending",
}
_WORK_TYPE_LABELS = {
    9001: "New Construction",
    9002: "Renovation/Alteration",
    9003: "Additions to Existing Building",
    9004: "Historic Preservation",
    9005: "Public Right of Way",
}

_CITY_STATE_ZIP = re.compile(r"^(?P<city>.+?),\s*(?P<state>[A-Z]{2})\s+(?P<zip>\d{5})(?:-\d{4})?$")
_TAG = re.compile(r"<[^>]+>")


def _status_label(code: object) -> Optional[str]:
    """Known TABS label; an unmapped code stays visible (and unrecognized) instead of becoming 'no status'."""
    if code is None or code == "":
        return None
    return _STATUS_LABELS.get(code) or f"TDLR status code {code}"


def _clean(fragment: str) -> str:
    return " ".join(html.unescape(_TAG.sub(" ", fragment)).split())


def _dd_values(page: str, label: str) -> list[str]:
    """Return the <dd> values that follow <dt>{label}:</dt>."""
    match = re.search(
        rf"<dt>\s*{re.escape(label)}:?\s*</dt>((?:\s*<dd[^>]*>.*?</dd>)+)",
        page,
        re.IGNORECASE | re.DOTALL,
    )
    if match is None:
        return []
    return [_clean(value) for value in re.findall(r"<dd[^>]*>(.*?)</dd>", match.group(1), re.DOTALL)]


_ORGANIZATION_NAME = re.compile(
    r"(?:\b(?:L\.?L\.?C\.?|L\.?L\.?P\.?|L\.?P\.?|INC\.?|CORP(?:ORATION)?\.?|LTD\.?)$"
    r"|\b(?:health resources|hospital|university|school district|architects|engineering)\b)",
    re.IGNORECASE,
)


def parse_project_detail(page: str) -> dict:
    """Extract project facts and explicitly labeled organizations, not personal contacts."""
    address_lines = _dd_values(page, "Location Address")
    street = address_lines[0] if address_lines else ""
    city = state = zip_code = None
    if len(address_lines) > 1:
        city_line = _CITY_STATE_ZIP.match(address_lines[1])
        if city_line:
            city, state, zip_code = city_line["city"], city_line["state"], city_line["zip"]

    scope = _dd_values(page, "Scope of Work")
    square_feet = _dd_values(page, "Square Footage")
    area = None
    if square_feet:
        digits = re.match(r"[\d,]+", square_feet[0])
        if digits:
            area = float(digits.group(0).replace(",", ""))

    parties = {}
    for role, label in (("owner", "Owner Name"), ("design_firm", "Design Firm Name")):
        names = _dd_values(page, label)
        if names:
            name = " ".join(names[0].split())
            if len(name) <= 160 and "@" not in name and _ORGANIZATION_NAME.search(name):
                parties[role] = name

    schedule = {}
    for key, label in (("start_date", "Start Date"), ("completion_date", "Completion Date")):
        values = _dd_values(page, label)
        if values and re.fullmatch(r"\d{1,2}/\d{1,2}/\d{4}", values[0]):
            try:
                schedule[key] = datetime.strptime(values[0], "%m/%d/%Y").date().isoformat()
            except ValueError:
                continue

    current_status = _dd_values(page, "Current Status")

    return {
        "street": street,
        "city": city,
        "state": state,
        "zip_code": zip_code,
        "scope": scope[0] if scope else None,
        "area_sqft": area,
        "tdlr_parties": parties,
        "tdlr_schedule": schedule,
        "status": current_status[0] if current_status and current_status[0] else None,
    }


def _parse_created(raw: object) -> Optional[datetime]:
    if not isinstance(raw, str) or not raw:
        return None
    try:
        return datetime.fromisoformat(raw[:19]).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


class TdlrTabsConnector:
    """Implements domain.ports.PermitDataSource for TDLR TABS registrations."""

    def __init__(
        self,
        client: Optional[httpx.Client] = None,
        page_size: int = 100,
        location_city_id: int = DALLAS_CITY_ID,
        city_name: str = "Dallas",
        detail_cache: Optional[dict[str, dict]] = None,
    ):
        if page_size < 1:
            raise ValueError("page_size must be greater than zero")
        # Sequential, one request per second: TDLR is a state agency web app, not a bulk API.
        self._client = client or PoliteHttpClient(min_interval_seconds=1.0)
        self._owns_client = client is None
        self.page_size = page_size
        self.location_city_id = location_city_id
        # The search is filtered to this city, so every row belongs to it; the
        # detail page's free-text city can be spelled differently ("FT WORTH").
        self.city_name = city_name
        # project_number -> previously parsed detail; registrations' locations don't change,
        # so only new registrations cost a detail-page request.
        self.detail_cache = detail_cache or {}
        self.detail_requests = 0

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _search(self, since: date, through: date) -> list[dict]:
        rows: list[dict] = []
        start = 0
        while True:
            payload = {
                "draw": "1",
                "start": str(start),
                "length": str(self.page_size),
                "order[0][column]": "3",
                "order[0][dir]": "desc",
                "columns[3][data]": "ProjectCreatedOn",
                "LocationCity": str(self.location_city_id),
                "RegistrationDateBegin": since.strftime("%m/%d/%Y"),
                "RegistrationDateEnd": through.strftime("%m/%d/%Y"),
            }
            try:
                response = self._client.post(SEARCH_URL, data=payload)
                response.raise_for_status()
                body = response.json()
            except httpx.HTTPError as exc:
                raise PortalError(f"TDLR TABS search failed: {exc}") from exc
            except ValueError as exc:
                raise PortalError(f"TDLR TABS search returned invalid JSON: {exc}") from exc

            page = body.get("data") if isinstance(body, dict) else None
            if not isinstance(page, list) or not all(isinstance(row, dict) for row in page):
                raise PortalError("TDLR TABS search returned an unexpected JSON response shape")

            rows.extend(page)
            start += len(page)
            total = body.get("recordsFiltered")
            if len(page) < self.page_size or (isinstance(total, int) and start >= total):
                return rows

    def _fetch_detail(self, project_number: str) -> dict:
        cached = self.detail_cache.get(project_number)
        if cached is not None:
            return cached
        self.detail_requests += 1
        try:
            response = self._client.get(f"{DETAIL_URL}/{project_number}")
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise PortalError(f"TDLR TABS detail request failed for {project_number}: {exc}") from exc
        return parse_project_detail(response.text)

    def fetch_permits(
        self,
        since: date,
        zip_codes: Optional[list[str]] = None,
        min_valuation_usd: Optional[float] = None,
    ) -> list[PermitFiling]:
        today = date.today()
        if since > today:
            return []

        candidates = []
        for row in self._search(since, today):
            project_number = row.get("ProjectNumber")
            created = _parse_created(row.get("ProjectCreatedOn"))
            cost = row.get("EstimatedCost")
            cost = float(cost) if isinstance(cost, (int, float)) else None
            if not project_number or created is None or not since <= created.date() <= today:
                continue
            if min_valuation_usd is not None and (cost is None or cost < min_valuation_usd):
                continue
            candidates.append((row, project_number, created, cost))

        details = [self._fetch_detail(item[1]) for item in candidates]

        zip_set = set(zip_codes) if zip_codes else None
        filings: list[PermitFiling] = []
        for (row, project_number, created, cost), detail in zip(candidates, details, strict=True):
            normalized = normalize_address(detail["street"])
            # Skip placeholders such as "Various Locations" that would merge unrelated projects.
            if not re.search(r"\d", normalized):
                continue
            if zip_set is not None and detail["zip_code"] not in zip_set:
                continue

            work_type = _WORK_TYPE_LABELS.get(row.get("TypeOfWork"), "Unknown Work Type")
            name = (row.get("ProjectName") or row.get("FacilityName") or "").strip() or None
            description = detail.get("scope") or detail.get("description")
            # Older cached rows stored "name; scope" in one field.
            if description and name and description.startswith(f"{name}; "):
                description = description[len(name) + 2 :]

            filings.append(
                PermitFiling(
                    filing_id=f"{PermitSourceSystem.TDLR_TABS.value}:{project_number}",
                    source=PermitSourceSystem.TDLR_TABS,
                    external_permit_number=project_number,
                    permit_type_raw=f"TDLR TABS Registration - {work_type}",
                    trade=None,
                    is_building_permit=False,
                    status=_status_label(row.get("ProjectStatus")),
                    filed_date=created,
                    raw_street_address=detail["street"],
                    normalized_address_key=normalized,
                    city=self.city_name,
                    state=detail["state"] or "TX",
                    zip_code=detail["zip_code"],
                    valuation_usd=cost,
                    area_sqft=detail["area_sqft"],
                    contractor_raw=None,
                    work_description=description,
                    project_name=name,
                    tdlr_parties=detail["tdlr_parties"],
                    tdlr_schedule=detail["tdlr_schedule"],
                    source_url=f"{DETAIL_URL}/{project_number}",
                )
            )
        return filings

    def recheck(self, filings: list[PermitFiling]) -> list[PermitFiling]:
        """
        Current status from each registration's public detail page, bypassing
        the cache (saved/in-progress leads older than the search window).
        Registrations whose page can't be read or shows no status are left out.
        """
        rechecked = []
        for filing in filings:
            self.detail_requests += 1
            try:
                response = self._client.get(f"{DETAIL_URL}/{filing.external_permit_number}")
                response.raise_for_status()
            except httpx.HTTPError:
                continue
            status = parse_project_detail(response.text)["status"]
            if status:
                rechecked.append(filing.model_copy(update={"status": status}))
        return rechecked
