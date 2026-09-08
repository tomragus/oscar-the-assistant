"""Shared entry point for every AI generation call. Keeping this as the one
place that talks to Anthropic keeps career-context injection (see prompts.py)
and model/config choices consistent across resume, cover letter, and
free-response generation."""

import json
import re

import anthropic
import pydantic

from . import prompts

# the fit-check prompt (see prompts.py) is instructed to always start with this exact
# line, so the verdict can be split from its justification.
FIT_CHECK_RE = re.compile(r"^\s*Verdict:\s*(.+?)\s*\n+(.*)", re.DOTALL)

# the resume prompt asks for raw JSON, but the model sometimes wraps it in a Markdown
# code fence anyway - strip that defensively before parsing.
_JSON_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*\n(.*)\n\s*```\s*$", re.DOTALL)

# the free-response prompt asks the model to output only the answer, but it sometimes
# restates the question as a leading Markdown heading anyway - strip that defensively.
LEADING_HEADING_RE = re.compile(r"^\s*#{1,6}[^\n]*\n+")

# the keyword-extraction prompt asks for a bare list, but the model sometimes numbers or
# bullets it anyway - strips only an actual "- "/"1. " marker, not bare leading digits, so
# a real keyword like "5G network" or "3D modeling" doesn't lose its first character.
_LIST_MARKER_RE = re.compile(r"^\s*(?:[-*]\s+|\d+[.)]\s*)")

# Sonnet 5 is current-generation and priced for a high-volume single-user
# tool like this one; there's no need for frontier reasoning depth to
# tailor a resume or draft a cover letter.
MODEL = "claude-sonnet-5"
MAX_TOKENS = 4096
# the resume prompt asks for JSON, which has more overhead (keys, quoting, escaping) than
# the equivalent Markdown - a cut-off response breaks JSON parsing outright, so it gets
# more headroom than the other prompt types.
RESUME_MAX_TOKENS = 8192

_client = None


def _get_client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        # picks up ANTHROPIC_API_KEY from the environment; raises
        # anthropic.AuthenticationError at call time if it's missing/invalid.
        _client = anthropic.Anthropic()
    return _client


def _complete(system: str, user: str, max_tokens: int = MAX_TOKENS) -> str:
    # extended thinking is on by default for this model and eats into max_tokens - these
    # are all fixed-format generation tasks (JSON/prose to a template), not open-ended
    # reasoning, and on the resume prompt specifically, thinking has consumed the entire
    # token budget before any output text was produced, returning an empty completion.
    response = _get_client().messages.create(
        model=MODEL,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": user}],
        thinking={"type": "disabled"},
    )
    return "".join(block.text for block in response.content if block.type == "text")


def extract_ats_keywords(job_description: str) -> list[str]:
    system, user = prompts.keyword_extraction_prompt(job_description)
    raw = _complete(system, user)
    # defensive strip in case the model prefixes lines with numbering/bullets anyway
    lines = [_LIST_MARKER_RE.sub("", line.strip()) for line in raw.splitlines()]
    return [line for line in lines if line]


def generate_resume(
    master_resume: str,
    career_context: str,
    job_description: str,
    keywords: list[str],
    target_word_count: int,
) -> dict:
    system, user = prompts.resume_prompt(master_resume, career_context, job_description, keywords, target_word_count)
    raw = _complete(system, user, max_tokens=RESUME_MAX_TOKENS).strip()
    m = _JSON_FENCE_RE.match(raw)
    if m:
        raw = m.group(1).strip()
    try:
        parsed = json.loads(raw)
        return prompts.ResumeContent(**parsed).model_dump()
    except (json.JSONDecodeError, pydantic.ValidationError) as e:
        # docx_resume.py indexes these fields directly and would otherwise fail with an
        # opaque KeyError deep in the renderer - fail here instead, with a message that
        # says what actually happened (malformed AI output, not a backend bug).
        raise ValueError(f"The model returned malformed resume data, try generating again: {e}") from e


def check_fit(career_context: str, job_description: str) -> tuple[str, str]:
    """Returns (verdict, justification) - verdict is one of prompts.FIT_CHECK_GOOD /
    prompts.FIT_CHECK_MISMATCH (or the model's raw first line, defensively, if it doesn't
    follow the requested format)."""
    system, user = prompts.fit_check_prompt(career_context, job_description)
    raw = _complete(system, user).strip()
    m = FIT_CHECK_RE.match(raw)
    if not m:
        return raw, ""
    return m.group(1).strip(), m.group(2).strip()


def generate_cover_letter(
    career_context: str, job_description: str, company_name: str, hiring_manager: str
) -> str:
    system, user = prompts.cover_letter_prompt(career_context, job_description, company_name)
    body = _complete(system, user).strip()
    header = prompts.cover_letter_header(company_name, hiring_manager)
    closing = prompts.cover_letter_closing()
    return f"{header}\n\n{body}\n\n{closing}"


def generate_free_response(career_context: str, job_description: str, question: str) -> str:
    system, user = prompts.free_response_prompt(career_context, job_description, question)
    content = _complete(system, user)
    return LEADING_HEADING_RE.sub("", content, count=1)
