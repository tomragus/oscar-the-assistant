import json
from pathlib import Path

DOCUMENTS_DIR = Path(__file__).parent / "data" / "documents"

DEFAULT_DRAFT = {
    "mode": "resume",
    "job_description": "",
    "question": "",
    "keywords": None,
    "fit_note": None,
}


def _draft_path(application_id: str) -> Path:
    return DOCUMENTS_DIR / application_id / "draft.json"


def read_draft(application_id: str) -> dict:
    path = _draft_path(application_id)
    if not path.exists():
        return dict(DEFAULT_DRAFT)
    return json.loads(path.read_text())


def write_draft(application_id: str, draft: dict) -> None:
    path = _draft_path(application_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(draft))
