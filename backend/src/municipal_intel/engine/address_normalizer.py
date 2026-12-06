"""
Deterministic street-address normalization.

Pure function, zero I/O, zero external dependencies — must be imported by
domain/engine code only. Used to join PermitFiling rows filed under
inconsistent address spellings (abbreviations, suite numbers, directionals)
into a single Project.

Not a full USPS-grade address parser: this is intentionally a conservative,
deterministic normalizer so the same raw address always normalizes to the
same key. It must never guess a missing component.
"""

import re

_SUITE_PATTERN = re.compile(
    r"\b(ste|suite|unit|bldg|building|#)\.?\s*[:#]?\s*[a-z0-9\-]+\b",
    re.IGNORECASE,
)

# Retail "Space 2256" units (common in TDLR TABS). Requires a leading digit so
# street names such as "Space Center Blvd" are left intact.
_SPACE_UNIT_PATTERN = re.compile(r"\b(space|spc)\.?\s*#?\s*\d[a-z0-9\-]*\b", re.IGNORECASE)

_DIRECTIONAL_MAP = {
    "north": "n",
    "south": "s",
    "east": "e",
    "west": "w",
    "northeast": "ne",
    "northwest": "nw",
    "southeast": "se",
    "southwest": "sw",
}

_STREET_SUFFIX_MAP = {
    "street": "st",
    "avenue": "ave",
    "boulevard": "blvd",
    "drive": "dr",
    "lane": "ln",
    "road": "rd",
    "court": "ct",
    "circle": "cir",
    "parkway": "pkwy",
    "highway": "hwy",
    "place": "pl",
    "trail": "trl",
    "terrace": "ter",
    "square": "sq",
    "freeway": "fwy",
    "expressway": "expy",
}

_WORD_PATTERN = re.compile(r"[a-z0-9]+")

# Canonical street suffixes as they appear in normalized keys.
_STREET_SUFFIXES = frozenset(_STREET_SUFFIX_MAP.values()) | {
    "way", "loop", "path", "run", "pass", "row", "walk", "xing", "cv", "plz", "aly", "pt", "pike", "tpke",
}


def street_suffix_base(normalized_key: str) -> str | None:
    """The key without its street suffix ("3102 oak lawn ave" -> "3102 oak lawn"), or None if it has none."""
    words = normalized_key.split()
    if len(words) >= 3 and words[0][0].isdigit() and words[-1] in _STREET_SUFFIXES:
        return " ".join(words[:-1])
    return None


def normalize_address(raw_address: str) -> str:
    """
    Normalize a raw street address into a stable join key.

    Strips suite/unit/building numbers (these vary within the same
    building and would otherwise fragment one project into many), expands
    directional and street-suffix abbreviations to a canonical short form,
    collapses whitespace/punctuation, and lowercases.

    Examples:
        "2900 Walnut Hill Ln Ste:100"  -> "2900 walnut hill ln"
        "2900 WALNUT HILL LANE"       -> "2900 walnut hill ln"
        "123 N. Main Street, Bldg B"  -> "123 n main st"

    Returns "" for empty/whitespace-only input — callers must treat an
    empty key as "cannot be joined", never silently group unrelated
    filings under a blank key.
    """
    if not raw_address or not raw_address.strip():
        return ""

    text = raw_address.lower()
    text = _SUITE_PATTERN.sub(" ", text)
    text = _SPACE_UNIT_PATTERN.sub(" ", text)

    words = _WORD_PATTERN.findall(text)
    normalized_words = [
        _DIRECTIONAL_MAP.get(word, _STREET_SUFFIX_MAP.get(word, word))
        for word in words
    ]
    # Some sources repeat the whole address ("4860 Main St 4860 Main St").
    half = len(normalized_words) // 2
    if half and len(normalized_words) % 2 == 0 and normalized_words[:half] == normalized_words[half:]:
        normalized_words = normalized_words[:half]
    return " ".join(normalized_words).strip()
