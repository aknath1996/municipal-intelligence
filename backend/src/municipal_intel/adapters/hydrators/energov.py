"""
Polite Tyler EnerGov Citizen Self-Service (CSS) JSON hydrator for Collin County
cities (starting with McKinney, TX).

Uses EnerGov's public JSON endpoints:
  1. POST /api/energov/search/search           -> CaseId, CaseStatus, direct URL
  2. POST /api/energov/entity/contacts/search/search -> General Contractor & Applicant company names

Business names only (GlobalEntityName); personal FirstName/LastName/emails/phones
are intentionally ignored.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Optional

import httpx

from municipal_intel.adapters.hydrators.accela import AccelaHydrationResult, _non_placeholder_company


@dataclass(frozen=True)
class EnerGovAgency:
    base_url: str
    portal_url: str
    tenant_id: str
    tenant_name: str
    tenant_url: str
    portal_family: str


ENERGOV_AGENCIES: dict[str, EnerGovAgency] = {
    "McKinney, TX": EnerGovAgency(
        base_url="https://egov.mckinneytexas.org/energov_prod/selfservice",
        portal_url="https://egov.mckinneytexas.org/EnerGov_Prod/selfservice",
        tenant_id="1",
        tenant_name="EnerGovProd",
        tenant_url="SelfService",
        portal_family="ENERGOV_MCKINNEY",
    ),
    "Allen, TX": EnerGovAgency(
        base_url="https://cityofallentx-energovweb.tylerhost.net/apps/selfservice",
        portal_url="https://cityofallentx-energovweb.tylerhost.net/apps/selfservice",
        tenant_id="1",
        tenant_name="AllenTXProd",
        tenant_url="AllenTXProd",
        portal_family="ENERGOV_ALLEN",
    ),
}

_GC_ROLES = ("general contractor", "building contractor", "contractor")
_APPLICANT_ROLES = ("applicant", "owner", "architect", "engineer")


def pick_energov_companies(contacts: list[dict]) -> tuple[Optional[str], Optional[str], Optional[str]]:
    """
    From EnerGov entity contacts JSON, return (gc_company, gc_role, applicant_company).
    Reads GlobalEntityName only (never personal FirstName/LastName).
    """
    gc_name: Optional[str] = None
    gc_role: Optional[str] = None
    applicant_name: Optional[str] = None

    for c in contacts:
        role = (c.get("ContactTypeName") or "").strip()
        role_low = role.lower()
        company = _non_placeholder_company((c.get("GlobalEntityName") or "").strip() or None)
        if not company:
            continue
        if gc_name is None and any(k == role_low or (k == "general contractor" and k in role_low) for k in _GC_ROLES):
            gc_name = company
            gc_role = role
        elif applicant_name is None and any(k in role_low for k in _APPLICANT_ROLES):
            applicant_name = company

    return gc_name, gc_role, applicant_name


class EnerGovHydrator:
    """Throttled JSON hydrator for Tyler EnerGov Citizen Self-Service portals."""

    def __init__(
        self,
        *,
        delay_seconds: float = 1.5,
        timeout_seconds: float = 20.0,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.delay_seconds = delay_seconds
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout_seconds,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                "Accept": "application/json, text/plain, */*",
                "Accept-Language": "en-US,en;q=0.9",
            },
        )
        self._last_request_at: float = 0.0

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _pace(self) -> None:
        if self.delay_seconds <= 0 or self._last_request_at == 0.0:
            self._last_request_at = time.monotonic()
            return
        elapsed = time.monotonic() - self._last_request_at
        if elapsed < self.delay_seconds:
            time.sleep(self.delay_seconds - elapsed)
        self._last_request_at = time.monotonic()

    def hydrate_permit(
        self,
        filing_id: str,
        jurisdiction: str,
        permit_number: str,
    ) -> AccelaHydrationResult:
        agency = ENERGOV_AGENCIES.get(jurisdiction)
        if agency is None:
            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family="UNSUPPORTED",
                last_error=f"No EnerGov agency configured for {jurisdiction}",
            )

        headers = {
            "tenantId": agency.tenant_id,
            "tenantName": agency.tenant_name,
            "Tyler-Tenant-Culture": "en-US",
            "Tyler-TenantUrl": agency.tenant_url,
            "Content-Type": "application/json",
        }
        keyword = permit_number.strip()
        # Allen stores Collin CAD 'YY-NNNNNN' reversed as 'NNNNNN-20YY-CB'.
        if jurisdiction == "Allen, TX":
            parts = keyword.split("-", 1)
            if len(parts) == 2 and len(parts[0]) == 2 and parts[0].isdigit():
                keyword = f"{parts[1]}-20{parts[0]}"

        payload = {
            "Keyword": keyword,
            "ExactMatch": True,
            "SearchModule": 1,
            "FilterModule": 1,
            "SearchMainAddress": False,
            "PlanCriteria": {"PageNumber": 0, "PageSize": 0},
            "PermitCriteria": {"PageNumber": 0, "PageSize": 0},
            "InspectionCriteria": {"PageNumber": 0, "PageSize": 0},
            "CodeCaseCriteria": {"PageNumber": 0, "PageSize": 0},
            "RequestCriteria": {"PageNumber": 0, "PageSize": 0},
            "BusinessLicenseCriteria": {"PageNumber": 0, "PageSize": 0},
            "ProfessionalLicenseCriteria": {"PageNumber": 0, "PageSize": 0},
            "LicenseCriteria": {"PageNumber": 0, "PageSize": 0},
            "ProjectCriteria": {"PageNumber": 0, "PageSize": 0},
            "PageNumber": 1,
            "PageSize": 5,
            "SortBy": "relevance",
            "SortAscending": False,
        }

        try:
            self._pace()
            r1 = self._client.post(f"{agency.base_url}/api/energov/search/search", json=payload, headers=headers)
            r1.raise_for_status()
            results = (r1.json().get("Result") or {}).get("EntityResults") or []
            if not results:
                return AccelaHydrationResult(
                    filing_id=filing_id,
                    portal_family=agency.portal_family,
                    last_error="Permit number not found on EnerGov public search",
                )

            # Prefer the exact permit matching our keyword (Allen can return a CO + CB row).
            hit = next(
                (
                    row
                    for row in results
                    if keyword.lower() in (row.get("CaseNumber") or "").lower()
                    and not (row.get("CaseNumber") or "").upper().endswith("-CO")
                ),
                results[0],
            )
            case_id = hit.get("CaseId")
            status = (hit.get("CaseStatus") or "").strip() or None
            record_url = f"{agency.portal_url}#/permit/{case_id}" if case_id else None

            gc_name: Optional[str] = None
            gc_role: Optional[str] = None
            applicant_company: Optional[str] = None
            if case_id:
                r2 = self._client.post(
                    f"{agency.base_url}/api/energov/entity/contacts/search/search",
                    json={
                        "EntityId": case_id,
                        "ModuleId": 1,
                        "PageNumber": 1,
                        "PageSize": 25,
                        "SortBy": "TYPE",
                        "SortAscending": True,
                    },
                    headers=headers,
                )
                if r2.status_code == 200:
                    contacts = r2.json().get("Result") or []
                    if isinstance(contacts, list):
                        gc_name, gc_role, applicant_company = pick_energov_companies(contacts)

            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family=agency.portal_family,
                portal_record_url=record_url,
                portal_status=status,
                licensed_contractor_name=gc_name,
                licensed_contractor_role=gc_role,
                licensed_contractor_license=None,
                applicant_company=applicant_company,
            )
        except (httpx.HTTPError, ValueError) as exc:
            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family=agency.portal_family,
                last_error=str(exc),
            )
