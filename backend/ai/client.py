"""Shared entry point for every AI generation call. Keeping this as the one
place that talks to Anthropic keeps career-context injection (see prompts.py)
and model/config choices consistent across resume, cover letter, and
free-response generation."""

import anthropic

from . import prompts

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


def generate_resume(master_resume: str, career_context: str, job_description: str) -> str:
    system, user = prompts.resume_prompt(master_resume, career_context, job_description)
    return _complete(system, user)


def generate_cover_letter(career_context: str, job_description: str) -> str:
    system, user = prompts.cover_letter_prompt(career_context, job_description)
    return _complete(system, user)


def generate_free_response(career_context: str, job_description: str, question: str) -> str:
    system, user = prompts.free_response_prompt(career_context, job_description, question)
    return _complete(system, user)
