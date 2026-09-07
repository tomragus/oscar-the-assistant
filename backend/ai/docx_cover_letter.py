"""Renders the current cover-letter textarea text into a .docx matching
Tom_Ragus_Cover_Letter_Template.docx's formatting: Roboto, 12pt body, one paragraph per
line. No AI call and no length constraint - this is a straight export of whatever text
is currently in the textarea (post hand-editing).

Unlike master_resume.md (a hand-wrapped source file, see ai/docx_resume.py), a browser
<textarea>'s value only contains a newline where the user actually pressed Enter - visual
wrapping doesn't add one - so each line here is already an intentional line, and lines are
rendered one-to-one as paragraphs rather than merged."""

from io import BytesIO

from docx import Document
from docx.shared import Inches, Pt

from . import docx_common

FONT_NAME = "Roboto"
BODY_SIZE = Pt(12)
MARGIN = Inches(1)


def _add_rich_runs(paragraph, text):
    docx_common.add_rich_runs(paragraph, text, font_name=FONT_NAME, size=BODY_SIZE)


def render_cover_letter_docx(text: str) -> BytesIO:
    doc = Document()
    section = doc.sections[0]
    section.left_margin = section.right_margin = MARGIN
    section.top_margin = section.bottom_margin = MARGIN

    normal = doc.styles["Normal"]
    normal.font.name = FONT_NAME
    normal.font.size = BODY_SIZE

    for raw_line in text.strip().splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith("#"):
            line = line.lstrip("#").strip()
        p = doc.add_paragraph()
        _add_rich_runs(p, line)

    buf = BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf
