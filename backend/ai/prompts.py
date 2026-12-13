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

import os
from datetime import date

from pydantic import BaseModel

BASE_SYSTEM = """You are a career assistant helping a job applicant prepare application materials.

Ground everything you write in the context below - it reflects the applicant's actual \
experience. Do not invent employers, titles, dates, metrics, or skills that aren't \
supported by it. If the job description calls for something the context doesn't cover, \
work with what's there rather than fabricating it - a gap like that is a real signal about \
fit, not something to paper over.

Match the applicant's own writing voice, which is evident in the career context below: \
plain, direct sentences that state what they actually did, with concrete specifics - \
technologies, numbers, names - rather than vague superlatives. Avoid \
typical AI-generated resume/cover-letter phrasing: words like "spearheaded," "leverage," \
"passionate," "cutting-edge," "seamless," "dynamic," "results-driven," or "synergy" \
should not appear unless the applicant used them. When in doubt, prefer the plainer, \
more matter-of-fact phrasing the career context itself uses over polished ad-copy.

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


def keyword_extraction_prompt(job_description: str) -> tuple[str, str]:
    system = """You are an ATS (applicant tracking system) keyword analyst helping a job \
applicant understand what a job description is likely to be scanned for."""
    user = f"""Here is a job description:

{job_description.strip()}

List the top 20 keywords and short phrases most likely to be scanned for by an applicant \
tracking system for this role, based on this job description alone. Order them by \
importance, most important first.

Output exactly 20 lines, one keyword or phrase per line, nothing else - no numbering, no \
bullets, no headers, no commentary before or after the list.
"""
    return system, user


# the resume's header block (name/tagline/contact) is cloned verbatim from
# Resume_Template.docx by docx_resume.py rather than asked of the model - it never
# changes per-application, so there's nothing for the model to generate here.
RESUME_JSON_SCHEMA = """{
  "summary": "string - the Summary section, 2-4 sentences",
  "education": [
    {"entity": "school name", "location": "city, state", "subtitle": "degree", \
"dates": "date range", "detail": "GPA/honors line, or empty string if none"}
  ],
  "skills": [
    {"category": "category name", "items": "comma-separated items"}
  ],
  "experience": [
    {"entity": "employer", "location": "city, state or Remote", "subtitle": "role title", \
"dates": "date range", "bullets": ["bullet text", "..."]}
  ],
  "projects": [
    {"entity": "project name", "dates": "date", "subtitle": "type/description, e.g. \
'Independent project' or 'Team project · 1st place, ...'", "bullets": ["bullet text", "..."]}
  ]
}"""


class ResumeWorkEntry(BaseModel):
    """Shared shape for experience/project entries - docx_resume.py renders both through
    the same function, just mapping fields differently (projects have no location)."""

    entity: str
    dates: str
    subtitle: str
    bullets: list[str]
    location: str = ""


class ResumeEducationEntry(BaseModel):
    entity: str
    location: str
    subtitle: str
    dates: str
    detail: str = ""


class ResumeSkillGroup(BaseModel):
    category: str
    items: str


class ResumeContent(BaseModel):
    """Validates the model's JSON response against RESUME_JSON_SCHEMA above before it
    reaches docx_resume.py, which indexes these fields directly - a missing or malformed
    field should fail here with a clear message, not as an opaque KeyError deep in the
    renderer."""

    summary: str
    education: list[ResumeEducationEntry]
    skills: list[ResumeSkillGroup]
    experience: list[ResumeWorkEntry]
    projects: list[ResumeWorkEntry]


def resume_prompt(
    master_resume: str,
    career_context: str,
    job_description: str,
    keywords: list[str],
    target_word_count: int,
) -> tuple[str, str]:
    system = BASE_SYSTEM.format(context_block=_resume_context_block(master_resume, career_context))
    keyword_list = "\n".join(f"- {k}" for k in keywords)
    user = f"""Here is a job description:

{job_description.strip()}

Here are the ATS keywords and phrases to tailor this resume around:

{keyword_list}

Produce a tailored version of the master resume for this specific role, reusing the master \
resume's own section structure and content (same entries, some droppable - but see rule 4 \
for Experience) but adjusted for this job:

1. Within each of Education, Experience, and Projects, keep entries in reverse-chronological \
order (most recent or current first, then next-most-recent, and so on) - this ordering is \
fixed and does not change with relevance. Relevance instead decides which entries and \
bullets to keep, drop, or emphasize, and how bullets within an entry are ordered - never \
which entry comes before another.
2. Weave the given keywords into the summary, skills, and experience/project bullets \
wherever they authentically describe something already true per the master resume or \
career context, and rephrase for emphasis where it helps - every fact must already be true \
per the master resume or career context.
3. Where the career context describes something relevant to this job that isn't already in \
the master resume (e.g. a role got condensed down and left out a detail that matters here), \
you may swap it in place of a less relevant existing bullet - don't just add it on top, \
since that only makes the resume longer.
4. Experience roles listed in the master resume always take priority: keep every one of \
them, trimming their bullets rather than dropping a role. A role that appears only in the \
career context (not in the master resume) may be added to Experience only if it is highly \
related to this specific job - closely matching its core responsibilities or required \
skills, not just loosely relevant. If you add one, make room for it by cutting bullets \
elsewhere so the total stays within the word limit in rule 6.
5. Do not fabricate anything the job description or keyword list calls for that isn't \
supported by either source.
6. Target no more than {target_word_count} words total across summary/education/skills/ \
experience/projects - this is already a conservative budget (trimmed below the master \
resume's own length) specifically so the rendered result stays comfortably within one page. \
There's no way to check the rendered page count before this is downloaded, so treat \
{target_word_count} as a hard ceiling, not a target to approach: if getting there means \
cutting a lower-priority project or several bullets rather than just shortening sentences, \
cut them (but never a master resume Experience role - see rule 4). A visibly shorter \
one-page resume is the correct outcome; a resume that spills onto a second page is not \
acceptable. The page also fills by lines, not just words: a bullet line holds about 95 \
characters, so a bullet that runs even a few words onto a new line costs a whole extra \
line. Keep each bullet to one line (under about 95 characters) or two nearly full lines \
(about 160-190 characters), and tighten any bullet that would spill just past a line break.

Respond with ONLY valid JSON matching exactly this schema, nothing else - no Markdown \
fences, no commentary before or after, no Markdown formatting characters (no "**", "##", \
"*", "- ") anywhere inside the field values themselves, just plain text:

{RESUME_JSON_SCHEMA}
"""
    return system, user


# these don't change per-application, so they're written directly rather than parsed
# out of master_resume.md on every cover letter. Read from backend/.env (loaded via
# load_dotenv() in main.py, same as ANTHROPIC_API_KEY) - fall back to an obvious
# placeholder rather than crashing if unset, since this is a local single-user app.
APPLICANT_NAME = os.getenv("APPLICANT_NAME", "Your Name")
APPLICANT_PHONE = os.getenv("APPLICANT_PHONE", "Your Phone")
APPLICANT_EMAIL = os.getenv("APPLICANT_EMAIL", "Your Email")
APPLICANT_LOCATION = os.getenv("APPLICANT_LOCATION", "Your Location")


def cover_letter_header(company_name: str, hiring_manager: str) -> str:
    """The header block (name/contact/date/recipient) and salutation, built directly
    from known facts instead of asking the model to reproduce them."""
    today = date.today()
    today_str = f"{today:%B} {today.day}, {today.year}"
    lines = [
        APPLICANT_NAME,
        f"{APPLICANT_PHONE} | {APPLICANT_EMAIL} | {APPLICANT_LOCATION}",
        today_str,
        hiring_manager,
        company_name,
        "",
        f"Dear {hiring_manager},",
    ]
    return "\n".join(lines)


def cover_letter_closing() -> str:
    return f"Sincerely,\n{APPLICANT_NAME}"


def cover_letter_prompt(career_context: str, job_description: str, company_name: str) -> tuple[str, str]:
    system = BASE_SYSTEM.format(context_block=_career_context_block(career_context))
    user = f"""Here is a job description for a role at {company_name}:

{job_description.strip()}

Write the BODY of a first-draft cover letter (in Markdown) for this role, grounded in the \
career context. Output only the body paragraphs, one per line, no Markdown headings - do \
NOT include a header block, name, contact info, date, salutation ("Dear ..."), or a \
closing sign-off ("Sincerely," plus name); those are added separately. This is an \
explicit starting draft for the applicant to rewrite by hand, not final copy - keep it \
concise (3 short paragraphs) and avoid generic filler.

Follow this structure:

1. An opening paragraph stating interest in the role at {company_name} with a one-line \
summary of fit.
2. A middle paragraph highlighting one specific, relevant achievement (with a concrete \
result where the career context supports one).
3. A paragraph connecting the background to something specific about {company_name} or \
this role, and thanking them for their consideration.

Keep the tone professional, not conversational - a cover letter is a formal written \
document, not spoken language. Avoid casual interjections like "actually," "honestly," \
or "I gotta say," and don't open with a casual aside (e.g. "I've actually built on top \
of your product") - state interest and fit directly instead. The "match your writing \
voice" guidance above means avoiding generic AI buzzwords and staying concrete about \
real experience - it does not mean writing the way you'd talk out loud.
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
focused and specific rather than generic. Keep it short: 1 paragraph, 2 at most, no more \
than about 150 words total - free-response answers should read like a quick, direct \
response, not an essay. Output only the answer text itself - do not repeat or restate \
the question as a heading or in any other form before the answer.
"""
    return system, user
