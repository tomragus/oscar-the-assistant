import json
from pathlib import Path

from atomic_write import atomic_write_text

DOCUMENTS_DIR = Path(__file__).parent / "data" / "documents"

DEFAULT_DRAFT = {
    "mode": "resume",
    "job_description": "",
    # which entry in this application's documents/free_response list the Tailor panel
    # currently shows - the question/answer pairs themselves live there, not here.
    "active_free_response_index": 0,
    "keywords": None,
}


def _draft_path(application_id: str) -> Path:
    return DOCUMENTS_DIR / application_id / "draft.json"


def read_draft(application_id: str) -> dict:
    path = _draft_path(application_id)
    if not path.exists():
        return dict(DEFAULT_DRAFT)
    draft = json.loads(path.read_text())

    # true structural migrations only - anything just missing (a key added to
    # DEFAULT_DRAFT since this draft was saved) is handled once by the merge below,
    # rather than needing its own "if key not in draft" case here.
    draft.pop("question", None)  # old single-question shape, no answer to carry forward
    # the fit check feature was removed - drop its keys from drafts saved before that
    draft.pop("fit_check", None)
    draft.pop("fit_note", None)

    return {**DEFAULT_DRAFT, **draft}


def write_draft(application_id: str, draft: dict) -> None:
    path = _draft_path(application_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(draft))
