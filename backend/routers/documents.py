from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

import career_context
import csv_store
import master_resume
import tailoring_draft
from ai import client as ai_client
from ai import docx_cover_letter, docx_resume

router = APIRouter(prefix="/applications/{application_id}/documents", tags=["documents"])

DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
# each shrink retry is a paid API call, so this stays small
MAX_SHRINK_RETRIES = 3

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


# must be declared before the "/{kind}" PUT route below, or a PUT to "/draft" would
# match "/{kind}" with kind="draft" first (Starlette matches routes in declaration order)
@router.get("/draft")
def get_draft(application_id: str):
    _require_application(application_id)
    return tailoring_draft.read_draft(application_id)


@router.put("/draft")
def save_draft(application_id: str, body: dict):
    _require_application(application_id)
    tailoring_draft.write_draft(application_id, body)
    return body


@router.put("/{kind}")
def save_document(application_id: str, kind: str, body: DocumentIn):
    row = csv_store.get_row(application_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found")
    if kind not in FILENAMES:
        raise HTTPException(status_code=404, detail="Unknown document kind")
    if csv_store.is_submitted(row):
        raise HTTPException(status_code=403, detail="Application is submitted; documents are locked")
    app_dir = DOCUMENTS_DIR / application_id
    app_dir.mkdir(parents=True, exist_ok=True)
    (app_dir / FILENAMES[kind]).write_text(body.content)
    return {"content": body.content}


@router.get("/resume/docx")
def get_resume_docx(
    application_id: str,
    job_description: Optional[str] = Query(None),
    keywords: Optional[list[str]] = Query(None),
):
    _require_application(application_id)
    path = DOCUMENTS_DIR / application_id / FILENAMES["resume"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="No resume saved for this application yet")
    content = path.read_text()

    baseline = master_resume.read_resume()
    context = career_context.read_context()
    # shrinking requires re-calling generate_resume, which needs the job description and
    # keyword list the resume was originally generated from - the frontend supplies these
    # when it has them (right after generating); without them we still return the best
    # single render rather than failing the download.
    can_shrink = bool(job_description and keywords)
    attempts = 0
    while not docx_resume.fits_one_page(content, baseline) and can_shrink and attempts < MAX_SHRINK_RETRIES:
        attempts += 1
        content, _fit_note = ai_client.generate_resume(
            baseline,
            context,
            job_description,
            keywords,
            shrink_hint=(
                f"The previous version ran long for one page (attempt {attempts}/{MAX_SHRINK_RETRIES}). "
                "Cut the least relevant bullets and tighten wording so it fits comfortably on a single page."
            ),
        )
    if attempts > 0:
        path.write_text(content)  # keep the saved Markdown in sync with what was downloaded

    buf = docx_resume.render_resume_docx(content)
    return StreamingResponse(
        buf,
        media_type=DOCX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="resume_{application_id}.docx"'},
    )


@router.put("/cover_letter/docx")
def export_cover_letter_docx(application_id: str, body: DocumentIn):
    _require_application(application_id)
    buf = docx_cover_letter.render_cover_letter_docx(body.content)
    return StreamingResponse(
        buf,
        media_type=DOCX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="cover_letter_{application_id}.docx"'},
    )
