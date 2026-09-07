"""Renders tailored resume Markdown into a .docx matching
Tom_Ragus_Resume_Master.docx's structure: centered name/tagline/contact block, bold
ALL-CAPS section headers, tab-aligned right-hand dates on bold entity/role lines,
"List Bullet" bullets, Arial, ~1in margins, Letter page size.

Parsing assumes the Markdown follows the same conventions master_resume.md and the
resume prompt (see ai/prompts.py: RESUME_SECTION_HEADERS) already use:
  ## Section Header
  **Entity Name** — Location          (bold entity, em-dash separated right-hand text)
  Role Title — Date range
  - bullet text
An em dash (—) is the separator recognized for right-aligned tab content; date ranges
themselves use an en dash (Jun 2026 – Present) so they aren't mistaken for a separator.
"""

import re
from io import BytesIO

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.shared import Inches, Pt

from . import docx_common

FONT_NAME = "Arial"
NAME_SIZE = Pt(17)
TAGLINE_SIZE = Pt(11)
CONTACT_SIZE = Pt(9)
HEADER_SIZE = Pt(11)
BODY_SIZE = Pt(9)
SIDE_MARGIN = Inches(0.65)
TOP_BOTTOM_MARGIN = Inches(0.32)
RIGHT_TAB_POS = Inches(7.2)  # page width (8.5in) minus side margins minus a hair

EM_DASH_SPLIT_RE = re.compile(r"\s+—\s+")


def _set_run(run, *, size=BODY_SIZE, bold=False):
    run.font.size = size
    run.font.bold = bold
    run.font.name = FONT_NAME


def _add_rich_runs(paragraph, text, *, size=BODY_SIZE):
    """Adds runs for a line of text, rendering **bold** spans as bold runs."""
    docx_common.add_rich_runs(paragraph, text, font_name=FONT_NAME, size=size)


def _add_heading(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(2)
    _set_run(p.add_run(text.upper()), size=HEADER_SIZE, bold=True)


def _add_tabbed(doc, left, right):
    p = doc.add_paragraph()
    p.paragraph_format.tab_stops.add_tab_stop(RIGHT_TAB_POS, WD_TAB_ALIGNMENT.RIGHT)
    _add_rich_runs(p, left)
    p.add_run("\t")
    _add_rich_runs(p, right)


def _add_bullet(doc, text):
    p = doc.add_paragraph(style="List Bullet")
    _add_rich_runs(p, text)


def _add_plain(doc, text):
    p = doc.add_paragraph()
    _add_rich_runs(p, text)


def _render_section_body(doc, lines):
    # soft-wrapped plain-text lines (e.g. a Summary paragraph wrapped across multiple
    # source lines) get merged back into one paragraph; bullets and entity/date lines
    # are never merged since each is already its own logical line.
    plain_buffer: list[str] = []

    def flush():
        if plain_buffer:
            _add_plain(doc, " ".join(plain_buffer))
            plain_buffer.clear()

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            flush()
            continue
        if line.startswith("- ") or line.startswith("* "):
            flush()
            _add_bullet(doc, line[2:].strip())
            continue
        parts = EM_DASH_SPLIT_RE.split(line, maxsplit=1)
        if len(parts) == 2:
            flush()
            _add_tabbed(doc, parts[0].strip(), parts[1].strip())
            continue
        plain_buffer.append(line)
    flush()


def _render_contact(doc, lines):
    lines = [l.strip() for l in lines if l.strip()]
    if not lines:
        return
    name_line, *rest = lines
    parts = EM_DASH_SPLIT_RE.split(name_line, maxsplit=1)
    name = parts[0].strip("* ").strip()

    p_name = doc.add_paragraph()
    p_name.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _set_run(p_name.add_run(name), size=NAME_SIZE, bold=True)

    if len(parts) == 2:
        p_tag = doc.add_paragraph()
        p_tag.alignment = WD_ALIGN_PARAGRAPH.CENTER
        _add_rich_runs(p_tag, parts[1].strip(), size=TAGLINE_SIZE)

    for line in rest:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        _add_rich_runs(p, line, size=CONTACT_SIZE)


def _split_sections(markdown_text: str) -> list[tuple[str, list[str]]]:
    sections: list[tuple[str, list[str]]] = []
    current_lines: list[str] = []
    current_header: str | None = None
    for raw_line in markdown_text.splitlines():
        m = re.match(r"^##\s+(.+?)\s*$", raw_line)
        if m:
            if current_header is not None:
                sections.append((current_header, current_lines))
            current_header = m.group(1)
            current_lines = []
        elif current_header is not None:
            current_lines.append(raw_line)
        # lines before the first "##" heading (e.g. a stray "# Name" title) are ignored -
        # the Contact section covers the name/tagline/contact block instead
    if current_header is not None:
        sections.append((current_header, current_lines))
    return sections


def render_resume_docx(markdown_text: str) -> BytesIO:
    doc = Document()
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.left_margin = section.right_margin = SIDE_MARGIN
    section.top_margin = section.bottom_margin = TOP_BOTTOM_MARGIN

    normal = doc.styles["Normal"]
    normal.font.name = FONT_NAME
    normal.font.size = BODY_SIZE

    for header, lines in _split_sections(markdown_text):
        if header.strip().lower() == "contact":
            _render_contact(doc, lines)
            continue
        _add_heading(doc, header)
        _render_section_body(doc, lines)

    buf = BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf


def _content_word_count(markdown_text: str) -> int:
    stripped = re.sub(r"[#*_`]", "", markdown_text)
    return len(stripped.split())


def fits_one_page(markdown_text: str, baseline_markdown: str, tolerance: float = 1.12) -> bool:
    """Heuristic one-page check: python-docx can't report rendered page count, so this
    compares word count against the master resume's own word count (a resume already
    known to fit one page) with a tolerance margin for wording/section differences."""
    return _content_word_count(markdown_text) <= _content_word_count(baseline_markdown) * tolerance
