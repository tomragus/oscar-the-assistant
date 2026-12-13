# Plan: Generalize Oscar the Assistant for public release

## Objective

This repo is a duplicate of the user's private, personal-use job-application assistant.
The goal is to strip every piece of personal information and personal data out of it —
from tracked files, from the working tree, and from git history — and replace the
personal identity that's hardcoded into the application code with per-user configuration,
so the repo can be pushed to a new public GitHub remote as a clean template anyone can
clone and use for their own job search. "Done" means: no personal name/email/phone/address
appears in any tracked file or in git history, no personal data (tracker rows, generated
documents, career narrative) ships in the repo, resume/cover-letter generation still works
end-to-end for a brand-new user with nothing filled in, and the new remote's history
contains no personal blobs recoverable via `git log`.

## Context

Read: `backend/routers/documents.py`, `backend/ai/prompts.py`, `backend/ai/docx_resume.py`,
`backend/ai/docx_cover_letter.py`, `backend/career_context.py`, `backend/master_resume.py`,
`backend/csv_store.py`, `.gitignore`, `README.md`, `CLAUDE.md`, `plan-docx-only-generation.md`,
and ran `git ls-files` / `git log` against the personal-data paths.

Key findings that shape this plan:

- **`backend/data/career_context.md`, `master_resume.md`, `applications.csv`, and
  `backend/data/documents/` are already gitignored and were never tracked** (confirmed via
  `git ls-files`). They need to be wiped locally (per your go-ahead — everything here is
  duplicated elsewhere) but require no git surgery.
- **The app already bootstraps cleanly with no data files present**: `career_context.py`
  and `master_resume.py` both return a built-in `PLACEHOLDER` string when their file is
  missing, and `csv_store.py` auto-creates `applications.csv` with just the header row on
  first access. A fresh clone with an empty `backend/data/` already works — no new template
  files need to be authored or shipped for these three.
- **`Tom_Ragus_Resume_Master.docx` (repo root) is a runtime dependency, not just a personal
  artifact**: `backend/ai/docx_resume.py` loads it by relative path (`TEMPLATE_PATH`) and
  clones its paragraphs by hardcoded index (`_PROTOTYPE_INDEX`) as formatting prototypes for
  every generated resume. The name/tagline/contact block (indices 0-2) is cloned **verbatim**
  — not text-substituted — because the contact line contains real hyperlink runs the code
  says "a generic text-swap can't safely rewrite." It must be replaced with a generic
  document of identical paragraph structure, not merely deleted.
- **`Tom_Ragus_Cover_Letter_Template.docx` (repo root) is *not* a runtime dependency** —
  `docx_cover_letter.py` builds its docx from scratch (hardcoded Roboto/12pt/1in) and only
  mentions the template file in a comment describing where that styling came from.
- **Both docx files, plus `plan-docx-only-generation.md`, are tracked in git** across all 11
  commits of this repo's history. `origin` points at the user's private GitHub repo
  (`tomragus/oscar-the-assistant`). Deleting them in a new commit would leave the old bytes
  recoverable from history, so this plan re-initializes git rather than rewriting it.
- **Hardcoded personal identity in code** (not data files): `backend/ai/prompts.py`
  (`APPLICANT_NAME`, `APPLICANT_PHONE`, `APPLICANT_EMAIL`, `APPLICANT_LOCATION`, used to
  build the cover-letter header) and `backend/routers/documents.py` (`RESUME_EXPORT_DIR`,
  `COVER_LETTER_EXPORT_DIR` — absolute paths under `/Users/tomragus/Desktop/oscar_files/` —
  and a hardcoded `"Tom_Ragus"` filename prefix in `_export_filename`).
- **The auto-export feature** in `documents.py` copies every generated document a second
  time to those fixed Desktop paths, on top of the normal save under
  `backend/data/documents/{application_id}/`. It's a personal convenience with no portable
  equivalent for other users.
- **`README.md` references a nonexistent `plan.md`** (stale even before this task).
  `plan-docx-only-generation.md` is dev-scratch for an already-shipped feature — no personal
  info, but not useful to a new user either.
- No license file currently exists.

## Decisions

- Resume template docx → build a generic replacement with the same paragraph structure/order, not delete outright.
- Cover letter template docx → delete the file; reword the now-stale code comment.
- Personal identity in code (name/phone/email/location) → move to a new `.env`-style config, documented in `.env.example`.
- Auto-export-to-Desktop feature → remove entirely; `backend/data/documents/` remains the only save location.
- Git history containing the tracked personal docx files → don't rewrite; start fresh history and push to a new/renamed remote, leaving the private repo untouched.
- `career_context.md` / `master_resume.md` → no template files needed; the existing missing-file `PLACEHOLDER` behavior already covers first-run onboarding.
- Local `applications.csv`, `backend/data/documents/`, `logs/` → wipe locally too, not just from git (user confirmed everything is duplicated elsewhere).
- `plan-docx-only-generation.md` → delete (stale dev-scratch, feature already shipped).
- `README.md`'s dangling `plan.md` reference → fix.
- License → add MIT license.
- Resume header (name/tagline/contact-with-hyperlinks) personalization → document that users edit the template docx directly; do not make this config-driven (avoids unsafe generic rewriting of hyperlink runs).
- Scope → repo/code/data cleanup only; no settings UI, no multi-user support, no auth.
- Delegation → most steps `[main]`; code genericization (config plumbing, export-feature removal, template docx generation) `[delegate to ai-engineer]`; a final leak-check `[delegate to security-engineer]` before anything is pushed publicly.

## Steps

### 1. Build the generic resume formatting template
Files: `Tom_Ragus_Resume_Master.docx` (root, to be replaced/renamed), `backend/ai/docx_resume.py`
Execution: [delegate to ai-engineer]
Done when: a new generic docx (e.g. `Resume_Template.docx`) exists at the same relative
location `docx_resume.py` expects, with placeholder name/tagline/contact/education/
experience/project/skills text but the exact same paragraph count and order the
`_PROTOTYPE_INDEX` map indexes into (including working hyperlink runs on the contact line);
`TEMPLATE_PATH` in `docx_resume.py` points at it; the old file is gone; a manual resume
generation still renders correctly end-to-end.

### 2. Remove the cover letter template docx and its stale reference
Files: `Tom_Ragus_Cover_Letter_Template.docx` (root), `backend/ai/docx_cover_letter.py`
Execution: [main]
Done when: the file is deleted and the module docstring/comment no longer names it as if it
were loaded.

### 3. Move applicant identity into configuration
Files: `backend/ai/prompts.py`, `backend/.env.example`, new config loader (e.g.
`backend/config.py`) if one doesn't already fit the existing pattern
Execution: [delegate to ai-engineer]
Done when: `APPLICANT_NAME`/`PHONE`/`EMAIL`/`LOCATION` are read from environment/config
instead of hardcoded, `.env.example` documents the new variables with placeholder values,
and a cover letter generated with unset values fails clearly or falls back to an obvious
placeholder rather than silently emitting "Tom Ragus."

### 4. Remove the auto-export-to-Desktop feature and generalize export filenames
Files: `backend/routers/documents.py`
Execution: [delegate to ai-engineer]
Done when: `RESUME_EXPORT_DIR`/`COVER_LETTER_EXPORT_DIR` and the second copy-out step are
gone, `backend/data/documents/{application_id}/` remains the sole save location, and
`_export_filename` no longer hardcodes `"Tom_Ragus"` (drop the name segment, or build it
from the new config if `APPLICANT_NAME` is set).

### 5. Wipe local personal data
Files: `backend/data/career_context.md`, `backend/data/master_resume.md`,
`backend/data/applications.csv`, `backend/data/documents/*`, `logs/*`
Execution: [main]
Done when: all listed files/directories are deleted from disk; a fresh backend restart
serves the built-in placeholders/empty CSV with no code changes needed (per existing
behavior in `career_context.py`/`master_resume.py`/`csv_store.py`).

### 6. Clean up stale docs and add a license
Files: `plan-docx-only-generation.md` (delete), `README.md` (fix the `plan.md` reference,
update onboarding to mention the new config vars from step 3), new `LICENSE` (MIT)
Execution: [main]
Done when: the stale plan doc is gone, README no longer points at a nonexistent file and
documents the applicant-config step, and an MIT `LICENSE` file exists at the repo root.

### 7. Security/PII audit of the generalized tree
Files: whole repo (read-only)
Execution: [delegate to security-engineer]
Done when: a grep/review pass across the final tree turns up no personal name, email,
phone number, absolute personal file path, or API key/secret outside `.env` (which stays
gitignored), and any findings are reported back before proceeding to step 8.

### 8. Re-initialize git history and publish to a new remote
Files: `.git/`, GitHub (new repo)
Execution: [main]
Done when: a new public GitHub repository exists (created by the user), the local working
tree has a fresh single-commit history containing only the generalized state, the new
remote is added, `origin` still points at (or has been repointed away from) the private
repo untouched, and the push to the new public remote succeeds.

## Out of scope

- New features, a settings UI, multi-user support, or authentication.
- Rewriting the private repo's existing git history or making it public itself.
- Restructuring the backend/frontend architecture beyond what's needed to remove personal
  hardcoding (e.g., not moving the resume template into a new directory layout).

## Risks

- The generic replacement resume docx (step 1) must preserve the *exact* paragraph
  count/order/hyperlink structure `docx_resume.py` indexes into — if it drifts, resume
  generation renders wrong sections or crashes. Rendering a real resume with it before
  moving on is the only real check.
- A fresh-history git re-init (step 8) discards this working copy's local `.git` — the
  private repo on GitHub is untouched only because we never push to `origin`, but any
  uncommitted-elsewhere local git state (stashes, unpushed branches) in this working copy
  would be lost. Worth a `git status`/`git stash list` check immediately before step 8.
- A security-engineer audit (step 7) reduces but doesn't guarantee zero leakage risk —
  it's a grep/review pass, not a guarantee against every possible personal-data shape.

---

Steps tagged for delegation: **1, 3, 4** → ai-engineer (3 invocations), **7** → security-engineer
(1 invocation). If you execute every tag, that's **4 subagent invocations** total. Steps
2, 5, 6, 8 stay in the main thread. Trigger each with "delegate to the ai engineer" /
"delegate to the security engineer" when you're ready for that step — I won't invoke any of
these on my own.
