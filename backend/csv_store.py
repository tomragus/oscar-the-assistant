import csv
import io
import threading
import uuid
from pathlib import Path
from typing import Optional

from atomic_write import atomic_write_text

DATA_DIR = Path(__file__).parent / "data"
CSV_PATH = DATA_DIR / "applications.csv"

# column order is also the CSV column order, so opening the file directly
# in Excel/Sheets matches the tracker's original spreadsheet layout.
FIELDNAMES = [
    "id",
    "rating",
    "status",
    "date_applied",
    "company_name",
    "position_title",
    "team",
    "referral",
    "listing_link",
    "salary",
    "location",
    "point_of_contact",
    "notes",
    "submitted",
]

# guards read-modify-write of the CSV file against concurrent requests in
# the same process (see plan.md risks: CSV rewrite is single-machine only).
_lock = threading.Lock()


def _ensure_csv() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not CSV_PATH.exists():
        with CSV_PATH.open("w", newline="") as f:
            csv.DictWriter(f, fieldnames=FIELDNAMES).writeheader()


def _read_all() -> list[dict]:
    _ensure_csv()
    with CSV_PATH.open(newline="") as f:
        return list(csv.DictReader(f))


def _write_all(rows: list[dict]) -> None:
    # build the CSV in memory, then write it out atomically - a write failure (or a row
    # dict with a stray key DictWriter rejects) can't leave applications.csv truncated,
    # since this is the only datastore in the app, with no backups.
    buf = io.StringIO(newline="")
    writer = csv.DictWriter(buf, fieldnames=FIELDNAMES, extrasaction="ignore")
    writer.writeheader()
    writer.writerows(rows)
    atomic_write_text(CSV_PATH, buf.getvalue())


def read_bool(raw: Optional[str]) -> Optional[bool]:
    """Decodes the CSV boolean convention: True/False are stored as those literal
    strings, unset as an empty string/None - the one place that convention lives, so
    every boolean column reads it the same way. See write_bool for the inverse."""
    if not raw:
        return None
    return raw == "True"


def write_bool(value: bool) -> str:
    return str(value)


def is_submitted(row: dict) -> bool:
    return read_bool(row.get("submitted")) or False


def list_rows() -> list[dict]:
    with _lock:
        return _read_all()


def get_row(row_id: str) -> Optional[dict]:
    with _lock:
        for row in _read_all():
            if row["id"] == row_id:
                return row
    return None


def create_row(fields: dict) -> dict:
    with _lock:
        rows = _read_all()
        row = {"id": uuid.uuid4().hex, **{k: fields.get(k, "") for k in FIELDNAMES if k != "id"}}
        rows.append(row)
        _write_all(rows)
        return row


def update_row(row_id: str, fields: dict) -> Optional[dict]:
    with _lock:
        rows = _read_all()
        updated = None
        for row in rows:
            if row["id"] == row_id:
                row.update({k: v for k, v in fields.items() if v is not None})
                updated = row
                break
        if updated is not None:
            _write_all(rows)
        return updated


def clear_all() -> None:
    with _lock:
        _write_all([])


def delete_row(row_id: str) -> bool:
    with _lock:
        rows = _read_all()
        remaining = [r for r in rows if r["id"] != row_id]
        if len(remaining) == len(rows):
            return False
        _write_all(remaining)
        return True
