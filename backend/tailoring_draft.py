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

    # true structural migrations only - anything just missing (a key added to
    # DEFAULT_DRAFT since this draft was saved) is handled once by the merge below,
    # rather than needing its own "if key not in draft" case here.
    draft.pop("question", None)  # old single-question shape, no answer to carry forward
    if "fit_note" in draft:
        # migrate the old keyword-mismatch note (only ever written when the fit was
        # weak) into the new verdict-labeled shape
        old_note = draft.pop("fit_note")
        draft["fit_check"] = (
            {"verdict": "Possible mismatch", "is_good_fit": False, "justification": old_note} if old_note else None
        )
    if draft.get("fit_check") and "is_good_fit" not in draft["fit_check"]:
        # backfill a draft saved before is_good_fit existed - fit_check was only ever
        # populated for a mismatch under the old shape, so False is the correct default
        draft["fit_check"]["is_good_fit"] = False

    return {**DEFAULT_DRAFT, **draft}


def write_draft(application_id: str, draft: dict) -> None:
    path = _draft_path(application_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(draft))
