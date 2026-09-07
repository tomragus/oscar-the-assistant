import json
import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import career_context
import csv_store
import master_resume
import tailoring_draft
from ai import client as ai_client
from ai import docx_cover_letter, docx_resume

router = APIRouter(prefix="/applications/{application_id}/documents", tags=["documents"])

DOCUMENTS_DIR = Path(__file__).parent.parent / "data" / "documents"

# resume/cover letter are each a single generated .docx; free response can have
# several question/answer pairs, so it's stored separately as a JSON list.
DOCX_FILENAMES = {
    "resume": "resume.docx",
    "cover_letter": "cover_letter.docx",
}
FREE_RESPONSE_FILENAME = "free_responses.json"

# resumes were still occasionally spilling onto a second page when targeted at the master
# resume's own word count, since keyword-weaving/rephrasing tends to run a bit longer than
# the source text - this trims the target so there's real margin for that.
RESUME_LENGTH_SAFETY_MARGIN = 0.85

# fixed local destinations this single-user app auto-saves generated documents to -
# not portable to another machine/user by design
RESUME_EXPORT_DIR = Path("/Users/tomragus/Desktop/oscar_files/resumes")
COVER_LETTER_EXPORT_DIR = Path("/Users/tomragus/Desktop/oscar_files/cover letters")

_UNSAFE_FILENAME_RE = re.compile(r'[\\/:*?"<>|]')


def _slugify_for_filename(text: str) -> str:
    return re.sub(r"\s+", "_", _UNSAFE_FILENAME_RE.sub("", text.strip()))


def _export_filename(row: dict, suffix: str) -> str:
    """"Tom_Ragus_{Company}_{Position}_{suffix}.docx" - company/position segments are
    omitted (not placeholder-filled) when that field is blank on the application row."""
    parts = ["Tom_Ragus"]
    for field in ("company_name", "position_title"):
        value = (row.get(field) or "").strip()
        if value:
            parts.append(_slugify_for_filename(value))
    parts.append(suffix)
    return "_".join(parts) + ".docx"


class ResumeGenerateRequest(BaseModel):
    job_description: str
    keywords: list[str]


class CoverLetterGenerateRequest(BaseModel):
    job_description: str


class FreeResponseEntry(BaseModel):
    question: str
    answer: Optional[str] = None


class FreeResponsesIn(BaseModel):
    entries: list[FreeResponseEntry]


def _get_row_or_404(application_id: str) -> dict:
    row = csv_store.get_row(application_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found")
    return row


def _require_application(application_id: str) -> None:
    _get_row_or_404(application_id)


def _require_not_submitted(row: dict) -> None:
    if csv_store.is_submitted(row):
        raise HTTPException(status_code=403, detail="Application is submitted; documents are locked")


def _read_free_responses(application_id: str) -> list[dict]:
    path = DOCUMENTS_DIR / application_id / FREE_RESPONSE_FILENAME
    if not path.exists():
        return []
    return json.loads(path.read_text())


@router.get("")
def get_documents(application_id: str):
    _require_application(application_id)
    app_dir = DOCUMENTS_DIR / application_id
    result = {}
    for kind, filename in DOCX_FILENAMES.items():
        result[kind] = (app_dir / filename).exists()
    result["free_response"] = _read_free_responses(application_id)
    return result


@router.get("/draft")
def get_draft(application_id: str):
    _require_application(application_id)
    return tailoring_draft.read_draft(application_id)


@router.put("/draft")
def save_draft(application_id: str, body: dict):
    row = _get_row_or_404(application_id)
    _require_not_submitted(row)
    tailoring_draft.write_draft(application_id, body)
    return body


@router.put("/free_response")
def save_free_responses(application_id: str, body: FreeResponsesIn):
    row = _get_row_or_404(application_id)
    _require_not_submitted(row)
    app_dir = DOCUMENTS_DIR / application_id
    app_dir.mkdir(parents=True, exist_ok=True)
    entries = [e.model_dump() for e in body.entries]
    (app_dir / FREE_RESPONSE_FILENAME).write_text(json.dumps(entries))
    return {"entries": entries}


@router.post("/resume/generate")
def generate_resume_docx(application_id: str, body: ResumeGenerateRequest):
    row = _get_row_or_404(application_id)
    _require_not_submitted(row)
    baseline = master_resume.read_resume()
    context = career_context.read_context()
    # trimmed below the master resume's own word count as a safety margin, since there's no
    # way to check the rendered page count before download - see prompts.resume_prompt
    target_word_count = int(docx_resume.content_word_count(baseline) * RESUME_LENGTH_SAFETY_MARGIN)
    resume = ai_client.generate_resume(baseline, context, body.job_description, body.keywords, target_word_count)
    buf = docx_resume.render_resume_docx(resume)
    app_dir = DOCUMENTS_DIR / application_id
    app_dir.mkdir(parents=True, exist_ok=True)
    (app_dir / DOCX_FILENAMES["resume"]).write_bytes(buf.getvalue())
    return {}


@router.post("/cover_letter/generate")
def generate_cover_letter_docx(application_id: str, body: CoverLetterGenerateRequest):
    row = _get_row_or_404(application_id)
    _require_not_submitted(row)
    company_name = row.get("company_name") or "the Company"
    hiring_manager = row.get("point_of_contact") or "Hiring Team"
    content = ai_client.generate_cover_letter(
        career_context.read_context(), body.job_description, company_name, hiring_manager
    )
    buf = docx_cover_letter.render_cover_letter_docx(content)
    app_dir = DOCUMENTS_DIR / application_id
    app_dir.mkdir(parents=True, exist_ok=True)
    (app_dir / DOCX_FILENAMES["cover_letter"]).write_bytes(buf.getvalue())
    return {}


@router.post("/resume/save")
def save_resume_docx(application_id: str):
    row = _get_row_or_404(application_id)
    path = DOCUMENTS_DIR / application_id / DOCX_FILENAMES["resume"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="No resume generated for this application yet")
    RESUME_EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    dest = RESUME_EXPORT_DIR / _export_filename(row, "CV")
    dest.write_bytes(path.read_bytes())
    return {"path": str(dest)}


@router.post("/cover_letter/save")
def save_cover_letter_docx(application_id: str):
    row = _get_row_or_404(application_id)
    path = DOCUMENTS_DIR / application_id / DOCX_FILENAMES["cover_letter"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="No cover letter generated for this application yet")
    COVER_LETTER_EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    dest = COVER_LETTER_EXPORT_DIR / _export_filename(row, "Cover_Letter")
    dest.write_bytes(path.read_bytes())
    return {"path": str(dest)}
