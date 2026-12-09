"""Focused tests for Frisco eTRAKiT search row parsing and building-permit matching."""

from municipal_intel.adapters.hydrators.etrakit import (
    parse_etrakit_search_rows,
    pick_etrakit_building_match,
)

FRISCO_HTML = """
<table>
<tr id="ctl00_cplMain_rgSearchRslts_ctl00__0">
  <td>B26-03427</td><td>SP12-0007</td><td>5757 WARREN PKWY 345</td><td>Integra Premier Services</td>
</tr>
<tr id="ctl00_cplMain_rgSearchRslts_ctl00__1">
  <td>ROW26-03427</td><td></td><td>1801 TIMBER RIDGE DR</td><td>Two Sons Fencing</td>
</tr>
</table>
"""


def test_parse_and_pick_frisco_building_contractor():
    rows = parse_etrakit_search_rows(FRISCO_HTML)
    assert len(rows) == 2
    assert pick_etrakit_building_match(rows, "26-03427") == ("B26-03427", "Integra Premier Services")
