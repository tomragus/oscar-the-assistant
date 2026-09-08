from pathlib import Path

from atomic_write import atomic_write_text

RESUME_PATH = Path(__file__).parent / "data" / "master_resume.md"

PLACEHOLDER = """# Master Resume

Paste your current condensed resume here (the same one you'd send to an employer).
This is the baseline that resume generation tailors and reorders per job - it is
distinct from career_context.md, which holds the fuller detail behind each role.
"""


def read_resume() -> str:
    if not RESUME_PATH.exists():
        return PLACEHOLDER
    return RESUME_PATH.read_text()


def write_resume(text: str) -> None:
    RESUME_PATH.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(RESUME_PATH, text)
