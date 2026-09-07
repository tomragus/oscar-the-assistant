"""Shared entry point for every AI generation call. Keeping this as the one
place that talks to Anthropic keeps career-context injection (see prompts.py)
and model/config choices consistent across resume, cover letter, and
free-response generation."""

import re

import anthropic

from . import prompts

# the resume prompt asks the model to append this section (see prompts.py) when the
# career context can't authentically support most of the ATS keywords - split out here
# so it never ends up in the saved/downloaded resume itself, only in the API response.
FIT_NOTE_RE = re.compile(r"\n##\s*Fit Note\s*\n(.*)", re.IGNORECASE | re.DOTALL)

# the free-response prompt asks the model to output only the answer, but it sometimes
# restates the question as a leading Markdown heading anyway - strip that defensively.
LEADING_HEADING_RE = re.compile(r"^\s*#{1,6}[^\n]*\n+")

# Sonnet 5 is current-generation and priced for a high-volume single-user
# tool like this one; there's no need for frontier reasoning depth to
# tailor a resume or draft a cover letter.
MODEL = "claude-sonnet-5"
MAX_TOKENS = 4096

_client = None


def _get_client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        # picks up ANTHROPIC_API_KEY from the environment; raises
        # anthropic.AuthenticationError at call time if it's missing/invalid.
        _client = anthropic.Anthropic()
    return _client


def _complete(system: str, user: str) -> str:
    response = _get_client().messages.create(
        model=MODEL,
        max_tokens=MAX_TOKENS,
        system=system,
        messages=[{"role": "user", "content": user}],
    )
    return "".join(block.text for block in response.content if block.type == "text")


def extract_ats_keywords(job_description: str) -> list[str]:
    system, user = prompts.keyword_extraction_prompt(job_description)
    raw = _complete(system, user)
    # defensive strip in case the model prefixes lines with numbering/bullets anyway
    lines = [line.strip().lstrip("-*0123456789. \t") for line in raw.splitlines()]
    return [line for line in lines if line]


def _split_fit_note(markdown_text: str) -> tuple[str, str | None]:
    m = FIT_NOTE_RE.search(markdown_text)
    if not m:
        return markdown_text, None
    fit_note = m.group(1).strip() or None
    content = markdown_text[: m.start()].rstrip() + "\n"
    return content, fit_note


def generate_resume(
    master_resume: str,
    career_context: str,
    job_description: str,
    keywords: list[str],
    shrink_hint: str | None = None,
) -> tuple[str, str | None]:
    """Returns (resume_markdown, fit_note) - fit_note is None when the role looks like a
    reasonable fit for the given keywords."""
    system, user = prompts.resume_prompt(master_resume, career_context, job_description, keywords, shrink_hint)
    return _split_fit_note(_complete(system, user))


def generate_cover_letter(career_context: str, job_description: str) -> str:
    system, user = prompts.cover_letter_prompt(career_context, job_description)
    return _complete(system, user)


def generate_free_response(career_context: str, job_description: str, question: str) -> str:
    system, user = prompts.free_response_prompt(career_context, job_description, question)
    content = _complete(system, user)
    return LEADING_HEADING_RE.sub("", content, count=1)
