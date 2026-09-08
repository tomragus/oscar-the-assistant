"""Small helpers shared by more than one router - kept here instead of one router
importing another's internals, and kept out of csv_store.py since it's a pure data
layer with no FastAPI dependency."""

from fastapi import HTTPException

import csv_store


def get_row_or_404(application_id: str) -> dict:
    row = csv_store.get_row(application_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found")
    return row
