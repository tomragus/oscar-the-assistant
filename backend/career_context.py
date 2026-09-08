from pathlib import Path

from atomic_write import atomic_write_text

CONTEXT_PATH = Path(__file__).parent / "data" / "career_context.md"

PLACEHOLDER = """# Career Context

Paste your master resume and any other career facts you want the AI generator
to draw on (past roles, projects, skills, achievements, preferred phrasing).
This file is sent verbatim as grounding context for every generated resume,
cover letter, and free-response draft.
"""


def read_context() -> str:
    if not CONTEXT_PATH.exists():
        return PLACEHOLDER
    return CONTEXT_PATH.read_text()


def write_context(text: str) -> None:
    CONTEXT_PATH.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(CONTEXT_PATH, text)
