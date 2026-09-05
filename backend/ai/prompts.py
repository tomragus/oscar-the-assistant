"""Prompt construction for all AI generation. Every generated document is
grounded by injecting the user's career context into the system prompt, so
this is the one place that formatting happens."""

BASE_SYSTEM = """You are a career assistant helping a job applicant prepare application materials.

Ground everything you write in the CAREER CONTEXT below - it is the applicant's actual \
resume and career facts. Do not invent employers, titles, dates, metrics, or skills that \
aren't supported by the career context. If the job description calls for something the \
career context doesn't cover, work with what's there rather than fabricating it.

CAREER CONTEXT:
{career_context}
"""


def _system_prompt(career_context: str) -> str:
    return BASE_SYSTEM.format(career_context=career_context.strip())


def resume_prompt(career_context: str, job_description: str) -> tuple[str, str]:
    system = _system_prompt(career_context)
    user = f"""Here is a job description:

{job_description.strip()}

Write two things in Markdown:

1. A tailored resume (in Markdown) that reorders and rephrases the career context to \
best fit this specific job, emphasizing the most relevant experience and skills first. \
Keep it to the same underlying facts - tailoring means emphasis and phrasing, not new \
content.
2. A section titled "## Top 20 ATS Keywords" with a numbered list of the 20 keywords and \
phrases most likely to be scanned for by an applicant tracking system for this role, \
based on the job description.
"""
    return system, user


def cover_letter_prompt(career_context: str, job_description: str) -> tuple[str, str]:
    system = _system_prompt(career_context)
    user = f"""Here is a job description:

{job_description.strip()}

Write a first-draft cover letter (in Markdown) for this role, grounded in the career \
context. This is an explicit starting draft for the applicant to rewrite by hand, not \
final copy - keep it concise (3-4 short paragraphs) and avoid generic filler.
"""
    return system, user


def free_response_prompt(career_context: str, job_description: str, question: str) -> tuple[str, str]:
    system = _system_prompt(career_context)
    user = f"""Here is a job description:

{job_description.strip()}

The application includes this free-response question:

"{question.strip()}"

Write a first-draft answer (in Markdown) grounded in the career context. This is an \
explicit starting draft for the applicant to rewrite by hand, not final copy - keep it \
focused and specific rather than generic.
"""
    return system, user
