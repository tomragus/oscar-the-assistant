"""Prompt construction for all AI generation. Every generated document is
grounded by injecting the user's real career material into the system prompt,
so this is the one place that formatting happens.

Resume generation gets two distinct sources: the master resume (the current
condensed resume - the baseline structure to tailor) and the career context
(fuller, expository detail on each role - true facts that may not have made it
into the condensed resume but can be pulled in when relevant to a job). Cover
letter and free-response generation only need the career context, since
they're new prose rather than a reshaped copy of the resume.
"""

BASE_SYSTEM = """You are a career assistant helping a job applicant prepare application materials.

Ground everything you write in the context below - it reflects the applicant's actual \
experience. Do not invent employers, titles, dates, metrics, or skills that aren't \
supported by it. If the job description calls for something the context doesn't cover, \
work with what's there rather than fabricating it - a gap like that is a real signal about \
fit, not something to paper over.

{context_block}
"""


def _career_context_block(career_context: str) -> str:
    return f"CAREER CONTEXT:\n{career_context.strip()}"


def _resume_context_block(master_resume: str, career_context: str) -> str:
    return f"""MASTER RESUME (the applicant's current condensed resume - the baseline structure \
and content to tailor):
{master_resume.strip()}

CAREER CONTEXT (fuller detail behind each role - true facts you may pull in when tailoring, \
even if they were condensed out of the master resume above):
{career_context.strip()}"""


def resume_prompt(master_resume: str, career_context: str, job_description: str) -> tuple[str, str]:
    system = BASE_SYSTEM.format(context_block=_resume_context_block(master_resume, career_context))
    user = f"""Here is a job description:

{job_description.strip()}

Produce a tailored version of the master resume for this specific role, in Markdown:

1. Start from the master resume's structure and content. Reorder sections and bullets to \
put the most relevant experience first, and rephrase for emphasis where it helps - every \
fact must already be true per the master resume or career context.
2. Where the career context describes something relevant to this job that isn't already \
in the master resume (e.g. a role got condensed down and left out a detail that matters \
here), pull it in as a new or expanded bullet point.
3. Do not fabricate anything the job description calls for that isn't supported by either \
source.

Then add a section titled "## Top 20 ATS Keywords" with a numbered list of the 20 keywords \
and phrases most likely to be scanned for by an applicant tracking system for this role, \
based on the job description.
"""
    return system, user


def cover_letter_prompt(career_context: str, job_description: str) -> tuple[str, str]:
    system = BASE_SYSTEM.format(context_block=_career_context_block(career_context))
    user = f"""Here is a job description:

{job_description.strip()}

Write a first-draft cover letter (in Markdown) for this role, grounded in the career \
context. This is an explicit starting draft for the applicant to rewrite by hand, not \
final copy - keep it concise (3-4 short paragraphs) and avoid generic filler.
"""
    return system, user


def free_response_prompt(career_context: str, job_description: str, question: str) -> tuple[str, str]:
    system = BASE_SYSTEM.format(context_block=_career_context_block(career_context))
    user = f"""Here is a job description:

{job_description.strip()}

The application includes this free-response question:

"{question.strip()}"

Write a first-draft answer (in Markdown) grounded in the career context. This is an \
explicit starting draft for the applicant to rewrite by hand, not final copy - keep it \
focused and specific rather than generic.
"""
    return system, user
