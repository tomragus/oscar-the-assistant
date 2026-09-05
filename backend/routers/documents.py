from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import csv_store

router = APIRouter(prefix="/applications/{application_id}/documents", tags=["documents"])

DOCUMENTS_DIR = Path(__file__).parent.parent / "data" / "documents"

FILENAMES = {
    "resume": "resume.md",
    "cover_letter": "cover_letter.md",
    "free_response": "free_response.md",
}


class DocumentIn(BaseModel):
    content: str


def _require_application(application_id: str) -> None:
    if csv_store.get_row(application_id) is None:
        raise HTTPException(status_code=404, detail="Application not found")


@router.get("")
def get_documents(application_id: str):
    _require_application(application_id)
    app_dir = DOCUMENTS_DIR / application_id
    result = {}
    for kind, filename in FILENAMES.items():
        path = app_dir / filename
        result[kind] = path.read_text() if path.exists() else None
    return result


@router.put("/{kind}")
def save_document(application_id: str, kind: str, body: DocumentIn):
    _require_application(application_id)
    if kind not in FILENAMES:
        raise HTTPException(status_code=404, detail="Unknown document kind")
    app_dir = DOCUMENTS_DIR / application_id
    app_dir.mkdir(parents=True, exist_ok=True)
    (app_dir / FILENAMES[kind]).write_text(body.content)
    return {"content": body.content}
