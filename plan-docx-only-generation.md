# Plan: Docx-only generation for resume and cover letter

## Objective

Remove the Markdown intermediate step for resume and cover letter generation. Today,
generating either one calls the AI, returns Markdown to the frontend, saves that Markdown
as the "document," and lets the user edit it in an in-app textarea (with a live docx
preview pane) before separately exporting/downloading a `.docx`. Going forward, clicking
"Generate" does everything server-side in one shot — call the AI, render straight to
`.docx`, save that file — and the frontend never sees or stores Markdown for these two
document types again. Editing happens by opening the downloaded `.docx` in Word. Done
looks like: generating a resume or cover letter produces a persisted `.docx` file with no
Markdown round-trip, clicking the R/CL pill in the Documents column instantly downloads
that file (no modal), and all now-dead Markdown-editing/live-preview code is removed.

## Context

Read before writing this plan:

- `backend/routers/documents.py` — the per-application documents router. Today:
  `FILENAMES = {"resume": "resume.md", "cover_letter": "cover_letter.md"}`; `GET ""`
  returns each as raw Markdown text (or `None`); `PUT /{kind}` (generic, using a
  `DocumentIn{content: str}` body) saves Markdown for either kind and 403s if the
  application is submitted; `GET /resume/docx` reads the saved Markdown, runs an
  AI-shrink-retry loop (up to `MAX_SHRINK_RETRIES = 3` extra paid calls) if the resume
  runs long, then renders and streams it; `PUT /resume/docx/preview` and
  `PUT /cover_letter/docx` are pure renders of whatever content the client currently has
  (added this session for the live-preview feature that this plan removes). The
  `/draft` GET/PUT routes must currently be declared before the generic `PUT /{kind}`
  route to avoid a Starlette path-matching collision — deleting `PUT /{kind}` entirely
  removes that fragility as a side effect.
- `backend/routers/generate.py` — stateless, application-agnostic generation.
  `POST /generate/resume` and `POST /generate/cover-letter` call the AI and return
  Markdown `content` (+ `fit_note` for resume); the frontend separately persists it via
  `PUT /documents/{kind}`. `POST /generate/resume/keywords` and
  `POST /generate/free-response` are unrelated to this plan and stay as-is.
- `backend/ai/client.py` — `generate_resume(..., shrink_hint=None)` accepts an optional
  hint used only by the shrink-retry loop; `generate_cover_letter` and
  `generate_free_response` are plain single-call functions. `_split_fit_note` (regex-strip
  of a trailing `## Fit Note` section) stays untouched.
- `backend/ai/prompts.py` — `resume_prompt(..., shrink_hint=None)` appends a
  "this is a re-generation to make it shorter" block when a hint is passed. No existing
  mechanism tells the model an approximate target length up front.
- `backend/ai/docx_resume.py` — `_content_word_count(text)` (private) and
  `fits_one_page(markdown_text, baseline_markdown, tolerance=1.12)` (word-count heuristic,
  since python-docx can't report rendered page count) are only used by the shrink-retry
  loop being removed.
- `backend/ai/docx_cover_letter.py` — `render_cover_letter_docx(content) -> BytesIO`, a
  pure function, unaffected internally; just gets called from a different place (generate
  time instead of export time).
- `frontend/src/api.ts` — `Documents.resume`/`.cover_letter` are `string | null`
  (Markdown); `DocumentKind = "resume" | "cover_letter"`; `generateResume`,
  `generateCoverLetter`, `saveApplicationDocument`, `downloadResumeDocx` (query-param
  shrink hint), `exportCoverLetterDocx` (renders from live content), and the
  `previewResumeDocx`/`previewCoverLetterDocx`/`fetchResumeDocxPreview`/
  `fetchCoverLetterDocx` helpers all exist for the flow being replaced.
- `frontend/src/components/TailoringPanel.tsx` — `generate()` calls `api.generateResume`/
  `api.generateCoverLetter`, then `onGenerated(mode, content)` with the Markdown string.
- `frontend/src/components/SpreadsheetTable.tsx` — `DOC_KINDS.map(...)` pills open
  `DocumentModal` (split-pane: Markdown textarea left, `DocxPreviewPane` — a debounced,
  `docx-preview`-rendered live preview — right) via `docEditor` state; `handleDocSave`
  persists edits; `resumeMeta` threads the draft's keywords/job description into the modal
  for the shrink-retry download. The K (Keywords) and FR (Free Response) pills/modals are
  separate components, untouched by this plan.
- `frontend/src/index.css` — `.notes-modal-wide`, `.document-modal-split`,
  `.document-modal-markdown`, `.docx-preview-pane`, `.docx-preview-container` all support
  the modal being removed. `.document-modal-actions` stays — the Free Response modal's
  Copy button also uses it.
- `frontend/package.json` — `docx-preview` was added this session specifically for the
  live-preview feature this plan removes.
- Real data check: `backend/data/documents/{68bdbec1...,39142cb9...,8e3a7f18...}/` each
  have a `resume.md` and/or `cover_letter.md` from earlier testing, tied to real rows in
  `applications.csv` (the Suno/ML Engineer row plus two test rows). Per your answer below,
  these are left as-is (orphaned, unread by the new code) rather than migrated.

## Decisions

- Clicking the R/CL pill in Documents: **instant download, no modal.** The live-preview
  split-pane feature built this session is removed entirely, not repurposed.
- Automatic "shrink and retry if over one page" AI loop: **dropped.** Replaced by a
  static prompt instruction to aim for a target length and explicitly favor undershooting
  over overshooting, computed from the master resume's own word count. One AI call per
  generation, no retries.
- After clicking Generate: **just mark the pill filled**, consistent with today — no
  auto-download.
- Free response: **unchanged.** Stays in-app, editable plain-text answers, no docx.
- Existing `resume.md`/`cover_letter.md` test files on disk: **left as-is**, not migrated.
  They become inert; you'll regenerate for any application you still care about.
- Scope boundary: nothing else called out — keyword extraction, career context, master
  resume, and the submission lock all stay as they are.
- Delegation: **the whole implementation goes to `ai-engineer`** in one pass, since
  frontend and backend here are tightly coupled (frontend depends on the new endpoint
  response shapes), not independent work. This is why most steps below are tagged
  `[delegate to ai-engineer]` rather than defaulting to `[main]` — a deliberate deviation
  from the usual majority-`[main]` guidance, per your explicit choice.

## Steps

### 1. Fold resume/cover-letter generation into per-application docx-producing endpoints
Files: `backend/routers/documents.py`
Execution: [delegate to ai-engineer]
Done when: `POST /applications/{id}/documents/resume/generate` (body: `job_description`,
`keywords`) and `POST /applications/{id}/documents/cover_letter/generate` (body:
`job_description`) exist. Each checks the application exists (404) and isn't submitted
(403), calls the AI, renders the result immediately via `docx_resume.render_resume_docx`/
`docx_cover_letter.render_cover_letter_docx`, and writes the bytes to
`resume.docx`/`cover_letter.docx` under that application's documents directory. The resume
endpoint returns `{fit_note}`. The old `PUT /{kind}`, `DocumentIn` model, `FILENAMES`
dict, `PUT /resume/docx/preview`, and the shrink-retry loop are deleted. `GET /resume/docx`
and `GET /cover_letter/docx` become plain file-streaming endpoints (404 if not yet
generated, no query params, no body). `GET /documents` returns `resume`/`cover_letter` as
booleans (docx file exists) instead of Markdown text.

### 2. Simplify the AI client and resume prompt for single-pass, undershoot-biased length
Files: `backend/ai/client.py`, `backend/ai/prompts.py`, `backend/ai/docx_resume.py`
Execution: [delegate to ai-engineer]
Done when: `shrink_hint`/`shrink_block` are removed from `generate_resume` and
`resume_prompt`. `resume_prompt` gains a `target_word_count: int` parameter and instructs
the model to aim for roughly that length, explicitly preferring to undershoot rather than
overshoot when unsure. `docx_resume.fits_one_page` is deleted (dead code) and
`_content_word_count` is renamed to public `content_word_count`, called from
`documents.py` (on the master resume) to produce the value passed into `resume_prompt`.

### 3. Remove the now-dead stateless generate endpoints
Files: `backend/routers/generate.py`
Execution: [delegate to ai-engineer]
Done when: `POST /generate/resume` and `POST /generate/cover-letter` and any
now-unused request/response models tied only to them are removed.
`POST /generate/resume/keywords` and `POST /generate/free-response` are untouched.

### 4. Rework `api.ts` for the docx-only resume/cover-letter flow
Files: `frontend/src/api.ts`
Execution: [delegate to ai-engineer]
Done when: `Documents.resume`/`Documents.cover_letter` are typed `boolean`.
`generateResume`, `generateCoverLetter`, `saveApplicationDocument`,
`previewResumeDocx`/`previewCoverLetterDocx` and their fetch helpers are removed. New
`generateResumeDocx(applicationId, jobDescription, keywords): Promise<{fit_note: string |
null}>` and `generateCoverLetterDocx(applicationId, jobDescription): Promise<void>` call
the new backend endpoints. `downloadResumeDocx`/`exportCoverLetterDocx` become plain
blob-download calls keyed only by `applicationId` (no content/query-param arguments).

### 5. Rewire the Tailor panel's generate flow
Files: `frontend/src/components/TailoringPanel.tsx`, `frontend/src/App.tsx`
Execution: [delegate to ai-engineer]
Done when: clicking "Generate Resume"/"Generate Cover Letter" calls the new fused
endpoints with the active application's id, still updates `fit_note` in the draft, and
marks that document as generated without the frontend ever receiving or storing Markdown
content. `onGenerated`'s signature for resume/cover_letter no longer carries a `content`
string. Free response's generate path is untouched.

### 6. Replace the Documents-column modal with instant download for resume/cover letter
Files: `frontend/src/components/SpreadsheetTable.tsx`
Execution: [delegate to ai-engineer]
Done when: clicking the R or CL pill immediately triggers a `.docx` download, no modal.
`DocumentModal`, `DocxPreviewPane`, `docEditor` state, `handleDocSave`, and the
`resumeMeta` prop-threading are removed. The K and FR pills/modals are untouched. The
pill's filled/disabled state still reflects whether that document exists (boolean from
step 4/1).

### 7. Clean up now-dead CSS and the `docx-preview` dependency
Files: `frontend/src/index.css`, `frontend/package.json`
Execution: [delegate to ai-engineer]
Done when: `.notes-modal-wide`, `.document-modal-split`, `.document-modal-markdown`,
`.docx-preview-pane`, `.docx-preview-container` are removed (`.document-modal-actions`
stays — the Free Response modal still uses it). `docx-preview` is uninstalled
(`package.json`, lockfile, `node_modules`).

### 8. Verify end-to-end
Files: none (verification only)
Execution: [main]
Done when: `npm run build` and `npm run lint` pass in `frontend/`. A backend smoke test
confirms: generating a resume/cover letter for a fresh application produces a
non-empty, downloadable `.docx` and writes no `.md` file; the new generate endpoints
403 when the application is submitted; `GET /documents` returns booleans for
`resume`/`cover_letter`. Manual/console check that the Tailor panel and Documents pills
work against a running dev server with no type or console errors.

## Out of scope

- Free response generation, storage, or UI (stays exactly as it is today).
- Keyword extraction, career context, master resume editing, and the submission-lock
  mechanism itself (only what it locks changes, not how it works).
- Migrating the existing `resume.md`/`cover_letter.md` test files to `.docx` — left as
  inert, unread files per your answer.
- Any change to the actual `.docx` visual formatting/templates (`docx_resume.py`'s
  section/bullet/tab-alignment rendering, `docx_cover_letter.py`'s paragraph rendering) —
  only *when* rendering happens changes, not how.

## Risks

- **Dropping the shrink-retry is a real behavior regression, chosen deliberately.**
  Without a programmatic one-page check, an occasional resume may still run long — the
  new safeguard is prompt guidance only (word-count target, undershoot bias), which is
  usually but not always followed by the model. You'll be trimming in Word regardless, so
  this was an accepted tradeoff, but worth naming explicitly.
- **This is a one-way API reshape.** Fusing generate+persist into a single per-application
  endpoint means there's no longer a way to "generate without saving" for resume/cover
  letter. If a future feature wanted that (e.g., comparing two drafts before committing to
  one), it would need to be added back deliberately.
- **Orphaned test data.** The three existing applications with real `.md` files will show
  their R/CL pills as empty (no `.docx` exists yet) until regenerated, since the old files
  are intentionally not migrated or read by the new code.

---

**Delegation summary:** 7 of 8 steps are tagged `[delegate to ai-engineer]` (steps 1–7);
step 8 (verification) is `[main]`. Per your answer, these are intended to run as **one**
`ai-engineer` invocation covering all of steps 1–7 together (backend and frontend are
sequentially dependent, not independent parallel work) — the same way the submission-lock
feature was delegated earlier this session. If you instead choose to trigger delegation
per step, that would be up to 7 separate invocations. I'm stopping here — no
implementation, no subagent calls. Let me know how you'd like to proceed (e.g. "implement
the plan, delegating steps 1–7 to the ai engineer").