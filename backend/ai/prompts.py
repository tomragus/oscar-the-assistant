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


# Section headers the resume prompt asks for, in order. Kept identical to the ones used in
# master_resume.md (see backend/data/master_resume.md) so docx_resume.py can parse the
# model's Markdown output deterministically - same "## Header" / "**Entity** — Location" /
# "Role — Date" / "- bullet" conventions the grounding file already uses.
RESUME_SECTION_HEADERS = ["Contact", "Summary", "Education", "Skills", "Experience", "Projects"]


def resume_prompt(
    master_resume: str,
    career_context: str,
    job_description: str,
    keywords: list[str],
    shrink_hint: str | None = None,
) -> tuple[str, str]:
    system = BASE_SYSTEM.format(context_block=_resume_context_block(master_resume, career_context))
    keyword_list = "\n".join(f"- {k}" for k in keywords)
    headers = ", ".join(f'"## {h}"' for h in RESUME_SECTION_HEADERS)
    shrink_block = f"\n\nIMPORTANT - this is a re-generation to make the resume shorter: {shrink_hint}\n" if shrink_hint else ""
    user = f"""Here is a job description:

{job_description.strip()}

Here are the ATS keywords and phrases to tailor this resume around:

{keyword_list}

Produce a tailored version of the master resume for this specific role, in Markdown, \
reusing the master resume's own section structure and formatting conventions exactly:

1. Use these section headers, in this order, each as its own Markdown heading: {headers}. \
Keep every entry under Education/Experience/Projects formatted as "**Entity Name** — \
Location" on its own line, followed by "Role — Date range" on the next line, followed by \
"- " bullet points. Keep the Contact and Summary sections as plain lines/paragraphs, and \
Skills as "- **Category:** items" lines, exactly like the master resume does.
2. Weave the given keywords into the Summary, Skills, and Experience/Projects bullets \
wherever they authentically describe something already true per the master resume or \
career context. Reorder sections and bullets to put the most relevant experience first, \
and rephrase for emphasis where it helps - every fact must already be true per the master \
resume or career context.
3. Where the career context describes something relevant to this job that isn't already \
in the master resume (e.g. a role got condensed down and left out a detail that matters \
here), pull it in as a new or expanded bullet point.
4. Do not fabricate anything the job description or keyword list calls for that isn't \
supported by either source.
5. If, after doing your best, most of the keywords still can't be authentically worked in \
because the career context doesn't genuinely support them, add one final section titled \
"## Fit Note" with a short, honest paragraph flagging that this role may not be a great \
fit and briefly saying why. Omit this section entirely when the fit is reasonable.{shrink_block}
"""
    return system, user


def cover_letter_prompt(career_context: str, job_description: str) -> tuple[str, str]:
    system = BASE_SYSTEM.format(context_block=_career_context_block(career_context))
    user = f"""Here is a job description:

{job_description.strip()}

Write a first-draft cover letter (in Markdown) for this role, grounded in the career \
context. This is an explicit starting draft for the applicant to rewrite by hand, not \
final copy - keep it concise (3-4 short paragraphs) and avoid generic filler.

Follow this rough structure: an opening paragraph stating interest in the role with a \
one-line summary of fit, a middle paragraph highlighting one specific, relevant \
achievement (with a concrete result where the career context supports one), a paragraph \
connecting the background to something specific about this company or role, and a short \
closing paragraph thanking them and inviting next steps.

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
