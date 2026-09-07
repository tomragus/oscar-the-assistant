"""Renders tailored resume content (see ai/prompts.py: RESUME_JSON_SCHEMA) into a .docx
that is formatting-identical to Tom_Ragus_Resume_Master.docx.

Rather than reconstructing formatting from scratch (bold/italic/spacing/borders/bullet
numbering all guessed via regex on Markdown-ish text - the previous approach, which drifted
from the real template in several ways), this clones actual paragraphs out of the real
template file as formatting prototypes and swaps in new text, run by run. Whatever styling
the template has - fonts, sizes, colors, the border under section headers, the real bullet
numbering definition, tab stop positions - carries over exactly, because it IS the
template's own XML, not a reimplementation of it.
"""

import re
from copy import deepcopy
from io import BytesIO
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn

TEMPLATE_PATH = Path(__file__).resolve().parents[2] / "Tom_Ragus_Resume_Master.docx"

# paragraph index in the template that serves as the formatting prototype for each role
_PROTOTYPE_INDEX = {
    "name": 0,
    "tagline": 1,
    "contact": 2,
    "header": 3,  # "SUMMARY"
    "plain": 4,  # summary paragraph / education detail line
    "entity": 6,  # bold entity, tab, right text (location or date)
    "subtitle_dated": 7,  # italic subtitle, tab, right text (dates)
    "subtitle_plain": 38,  # italic subtitle, no tab (project type line)
    "bullet": 19,
    "skill": 13,  # bold "Category:" prefix, plain items
}

_W_R = qn("w:r")
_W_T = qn("w:t")


class _Prototypes:
    def __init__(self, path: Path):
        doc = Document(str(path))
        paras = doc.paragraphs
        self._protos = {role: deepcopy(paras[idx]._p) for role, idx in _PROTOTYPE_INDEX.items()}

    def verbatim(self, role: str):
        """An unmodified clone of the `role` prototype - used for the header block
        (name/tagline/contact), which never changes and, for the contact line, contains
        real hyperlink runs that a generic text-swap can't safely rewrite."""
        return deepcopy(self._protos[role])

    def render(self, role: str, texts: list[str]):
        """A fresh <w:p> element cloned from the `role` prototype, with each of its
        runs' text replaced by the corresponding entry in `texts` - same run formatting
        (bold/italic/color/size) and paragraph formatting (spacing/borders/tabs/bullet
        numbering) as the template line this role is cloned from."""
        p = deepcopy(self._protos[role])
        runs = p.findall(_W_R)
        while len(runs) < len(texts):
            clone = deepcopy(runs[-1])
            p.append(clone)
            runs.append(clone)
        for extra in runs[len(texts) :]:
            p.remove(extra)
        runs = runs[: len(texts)]
        for run_el, text in zip(runs, texts):
            t_el = run_el.find(_W_T)
            t_el.text = text
            t_el.set(qn("xml:space"), "preserve")
        return p


def _clear_body(doc):
    body = doc.element.body
    for child in list(body):
        if child.tag != qn("w:sectPr"):
            body.remove(child)


def _render_entry(protos, doc, entity, right, subtitle, subtitle_right, detail, bullets):
    doc.element.body.append(protos.render("entity", [entity, right]))
    if subtitle_right is not None:
        doc.element.body.append(protos.render("subtitle_dated", [subtitle, subtitle_right]))
    elif subtitle:
        doc.element.body.append(protos.render("subtitle_plain", [subtitle]))
    if detail:
        doc.element.body.append(protos.render("plain", [detail]))
    for bullet in bullets:
        doc.element.body.append(protos.render("bullet", [bullet]))


def render_resume_docx(resume: dict) -> BytesIO:
    protos = _Prototypes(TEMPLATE_PATH)
    doc = Document(str(TEMPLATE_PATH))
    _clear_body(doc)
    body = doc.element.body

    body.append(protos.verbatim("name"))
    body.append(protos.verbatim("tagline"))
    body.append(protos.verbatim("contact"))

    body.append(protos.render("header", ["SUMMARY"]))
    body.append(protos.render("plain", [resume["summary"]]))

    body.append(protos.render("header", ["EDUCATION"]))
    for e in resume["education"]:
        _render_entry(protos, doc, e["entity"], e["location"], e["subtitle"], e["dates"], e.get("detail"), [])

    body.append(protos.render("header", ["SKILLS"]))
    for s in resume["skills"]:
        body.append(protos.render("skill", [f"{s['category']}: ", s["items"]]))

    body.append(protos.render("header", ["EXPERIENCE"]))
    for e in resume["experience"]:
        _render_entry(protos, doc, e["entity"], e["location"], e["subtitle"], e["dates"], None, e["bullets"])

    body.append(protos.render("header", ["PROJECTS"]))
    for p in resume["projects"]:
        _render_entry(protos, doc, p["entity"], p["dates"], p["subtitle"], None, None, p["bullets"])

    buf = BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf


def content_word_count(markdown_text: str) -> int:
    stripped = re.sub(r"[#*_`]", "", markdown_text)
    return len(stripped.split())
