import json
from pathlib import Path

DOCUMENTS_DIR = Path(__file__).parent / "data" / "documents"

DEFAULT_DRAFT = {
    "mode": "resume",
    "job_description": "",
    # which entry in this application's documents/free_response list the Tailor panel
    # currently shows - the question/answer pairs themselves live there, not here.
    "active_free_response_index": 0,
    "keywords": None,
    # independent "does this job description fit the career context" check, not tied to
    # resume generation - {"verdict": str, "justification": str} or None
    "fit_check": None,
}


def _draft_path(application_id: str) -> Path:
    return DOCUMENTS_DIR / application_id / "draft.json"


def read_draft(application_id: str) -> dict:
    path = _draft_path(application_id)
    if not path.exists():
        return dict(DEFAULT_DRAFT)
    draft = json.loads(path.read_text())
    if "active_free_response_index" not in draft:
        # migrate from the old single-question shape: the question text used to live
        # here, but nothing had been generated yet under that shape, so there's no
        # answer to carry forward - just drop it and start the (now multi-question)
        # documents-side list empty.
        draft.pop("question", None)
        draft["active_free_response_index"] = 0
    if "fit_note" in draft:
        # migrate the old keyword-mismatch note (only ever written when the fit was
        # weak) into the new verdict-labeled shape
        old_note = draft.pop("fit_note")
        draft["fit_check"] = {"verdict": "Possible mismatch", "justification": old_note} if old_note else None
    return draft


def write_draft(application_id: str, draft: dict) -> None:
    path = _draft_path(application_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(draft))
