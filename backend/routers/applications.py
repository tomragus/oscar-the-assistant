import shutil
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import csv_store
from routers.documents import DOCUMENTS_DIR

router = APIRouter(prefix="/applications", tags=["applications"])


class ApplicationIn(BaseModel):
    """Fields a client can create/update. Everything optional except the two
    that make a tracker row meaningful (mirrors the original spreadsheet)."""

    rating: Optional[int] = None
    status: Optional[str] = None
    date_applied: Optional[str] = None
    company_name: str = ""
    position_title: str = ""
    team: Optional[str] = None
    referral: Optional[bool] = None
    listing_link: Optional[str] = None
    salary: Optional[str] = None
    location: Optional[str] = None
    point_of_contact: Optional[str] = None
    notes: Optional[str] = None
    submitted: Optional[bool] = None


class ApplicationUpdate(BaseModel):
    """Same fields as ApplicationIn, all optional, for partial updates.

    Deliberately excludes `submitted` - that only ever changes via the dedicated
    submit endpoint, not a generic field edit."""

    rating: Optional[int] = None
    status: Optional[str] = None
    date_applied: Optional[str] = None
    company_name: Optional[str] = None
    position_title: Optional[str] = None
    team: Optional[str] = None
    referral: Optional[bool] = None
    listing_link: Optional[str] = None
    salary: Optional[str] = None
    location: Optional[str] = None
    point_of_contact: Optional[str] = None
    notes: Optional[str] = None


class Application(ApplicationIn):
    id: str


def _row_to_application(row: dict) -> Application:
    return Application(
        id=row["id"],
        rating=int(row["rating"]) if row.get("rating") else None,
        status=row.get("status") or None,
        date_applied=row.get("date_applied") or None,
        company_name=row.get("company_name", ""),
        position_title=row.get("position_title", ""),
        team=row.get("team") or None,
        referral=(row["referral"] == "True") if row.get("referral") else None,
        listing_link=row.get("listing_link") or None,
        salary=row.get("salary") or None,
        location=row.get("location") or None,
        point_of_contact=row.get("point_of_contact") or None,
        notes=row.get("notes") or None,
        submitted=csv_store.is_submitted(row),
    )


def _model_to_fields(model: BaseModel) -> dict:
    data = model.model_dump(exclude_unset=True)
    fields = {}
    for key, value in data.items():
        if value is None:
            fields[key] = ""
        elif isinstance(value, bool):
            fields[key] = str(value)
        else:
            fields[key] = str(value)
    return fields


@router.get("", response_model=list[Application])
def list_applications():
    return [_row_to_application(r) for r in csv_store.list_rows()]


@router.get("/{application_id}", response_model=Application)
def get_application(application_id: str):
    row = csv_store.get_row(application_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found")
    return _row_to_application(row)


@router.post("", response_model=Application, status_code=201)
def create_application(application: ApplicationIn):
    row = csv_store.create_row(_model_to_fields(application))
    return _row_to_application(row)


@router.patch("/{application_id}", response_model=Application)
def update_application(application_id: str, application: ApplicationUpdate):
    row = csv_store.update_row(application_id, _model_to_fields(application))
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found")
    return _row_to_application(row)


@router.post("/{application_id}/submit", response_model=Application)
def submit_application(application_id: str):
    row = csv_store.get_row(application_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found")
    if csv_store.is_submitted(row):
        raise HTTPException(status_code=409, detail="Application already submitted")
    row = csv_store.update_row(application_id, {"submitted": "True", "status": "applied"})
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found")
    return _row_to_application(row)


@router.post("/clear-session", status_code=204)
def clear_session():
    """Dev-only reset: wipes every tracker row and its generated documents.
    Never touches career_context.md or master_resume.md - those are grounding
    data, not session state."""
    for row in csv_store.list_rows():
        shutil.rmtree(DOCUMENTS_DIR / row["id"], ignore_errors=True)
    csv_store.clear_all()


@router.delete("/{application_id}", status_code=204)
def delete_application(application_id: str):
    if not csv_store.delete_row(application_id):
        raise HTTPException(status_code=404, detail="Application not found")
    # deleting a row also wipes its generated documents (resume/cover letter/free response)
    shutil.rmtree(DOCUMENTS_DIR / application_id, ignore_errors=True)
