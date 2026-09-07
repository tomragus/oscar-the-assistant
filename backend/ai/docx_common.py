"""Shared .docx rich-text rendering helper used by both docx_resume.py and
docx_cover_letter.py: each line of rendered text may contain Markdown-style
"**bold**" spans, which get split into separate bold/plain runs on the same
paragraph. Kept here once so a fix to the bold-parsing behavior (e.g. handling
unmatched "**" or nested emphasis) applies to both renderers."""

import re

BOLD_RE = re.compile(r"\*\*(.+?)\*\*")


def add_rich_runs(paragraph, text, *, font_name, size):
    """Adds runs for a line of text to `paragraph`, rendering **bold** spans as
    bold runs and everything else as plain runs, all in the given font/size."""
    pos = 0
    for m in BOLD_RE.finditer(text):
        if m.start() > pos:
            _add_run(paragraph, text[pos : m.start()], font_name, size, bold=False)
        _add_run(paragraph, m.group(1), font_name, size, bold=True)
        pos = m.end()
    if pos < len(text):
        _add_run(paragraph, text[pos:], font_name, size, bold=False)


def _add_run(paragraph, text, font_name, size, bold):
    run = paragraph.add_run(text)
    run.font.size = size
    run.font.bold = bold
    run.font.name = font_name
    return run
