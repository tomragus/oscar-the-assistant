# Job Application Assistant Dashboard — Starter Build Plan

## Objective

Build a simple, local, infrastructure-first version of a job application assistant: a FastAPI + React dashboard where the user can (1) track applications in a spreadsheet-like tracker, (2) paste a job description and get an AI-tailored resume with the top 20 likely ATS keywords, (3) optionally get a draft cover letter, and (4) optionally get a draft answer to a free-response application question. All AI generation is grounded in a stored "career context" (master resume + career facts) so first drafts start from real information instead of hallucinating.

This is a v1 scaffold meant to run locally and be iterated on afterward — favor the simplest working version of each piece over completeness. Done when a fresh clone can install, run both servers, and generate a resume/cover letter/free-response draft end to end.

## Context

- Backend: Python / FastAPI. Frontend: Vite + React + TypeScript.
- Local-only tool, single user, no deployment or auth needed yet.
- Tracker should mirror the columns already used in the user's existing spreadsheet (`Job Application Tracker.xlsx`): Rating, Status, Date Applied, Company Name, Position Title, Team, Referral?, Listing Link, Salary, Location, Point of Contact, Notes.
- Career context is seeded from `Tom_Ragus_Resume_Master.docx` (master resume), entered as plain text.
- The AI calls (resume tailoring, cover letter draft, free-response draft, keyword extraction) all go through one shared backend module so career-context injection stays consistent everywhere.
- The cover letter and free-response outputs are explicitly starting drafts for the user to rewrite by hand, not final copy — no need to over-engineer their quality in v1.
- Repo currently has no scaffold — no `/backend`, no `/frontend` — this plan starts from zero.

## Decisions

- **Storage: no database — a CSV file on the backend, kept in sync with the tracker table** (Tom's answer). Every add/edit/delete of a row rewrites `data/applications.csv` on the backend; generated documents are saved as per-application Markdown files (e.g. `data/documents/{application_id}/resume.md`) rather than database rows.
- **Tracker UI: a native editable React table, not a literal embedded Google Sheet or Excel file** (Claude default — flag for review). Gets the same day-to-day experience with far less setup; can be swapped for a real Sheets sync later.
- **Career context storage: plain text/Markdown, entered once and saved to a file** (Claude default — flag for review). No resume-file parsing (docx/PDF) in v1.
- **AI provider: Anthropic API, called from the backend only** (Claude default — flag for review). Frontend never holds the API key.
- **No Docker, no auth, no deployment config in v1** (Claude default — flag for review). Just two local dev processes: `uvicorn` and `vite`.
- **Out-of-scope list stays as originally written** (Tom's answer) — no changes to what's excluded.
- **Delegation depth: tag most implementation steps `[delegate to ai-engineer]`** (Tom's answer), rather than keeping them `[main]` — this is treated as ordinary feature/data-plumbing work per the ai-engineer's description, and Tom triggers each step's delegation himself per the CLAUDE.md gate.
- **No added QA or security review steps** (Tom's answer) — skipped for this pass; this stays a low-stakes local single-user tool for v1.

## Steps

### 1. Scaffold the repo
Files: `/backend/`, `/frontend/`, root `README.md`, root `.gitignore`
Execution: [delegate to ai-engineer]
Done when: `uvicorn` serves a placeholder FastAPI app and `npm run dev` serves a placeholder React page, both running locally side by side.

### 2. Build the CSV-backed tracker API
Files: `/backend/data/applications.csv`, `/backend/csv_store.py`, `/backend/routers/applications.py`
Execution: [delegate to ai-engineer]
Done when: You can create, list, edit, and delete a tracker row via the FastAPI docs page (`/docs`), and `applications.csv` reflects the change immediately and can be opened directly (e.g. in Excel) to see the same data.

### 3. Add career context storage
Files: `/backend/routers/context.py`, `/backend/career_context.py`
Execution: [delegate to ai-engineer]
Done when: You can save career context text through an endpoint and retrieve it back unchanged.

### 4. Build the AI generation module
Files: `/backend/ai/client.py`, `/backend/ai/prompts.py`
Execution: [delegate to ai-engineer]
Done when: Calling each function directly (e.g. in a script or test) with a sample job description returns sensible text grounded in the stored career context.

### 5. Wire generation into the API
Files: `/backend/routers/generate.py`
Execution: [delegate to ai-engineer]
Done when: Hitting each endpoint from `/docs` with a pasted job description returns and stores a generated document tied to the right application.

### 6. Scaffold the frontend app shell
Files: `/frontend/src/App.tsx`, `/frontend/src/routes/`
Execution: [delegate to ai-engineer]
Done when: Navigating between the two routes works and each can successfully fetch a placeholder response from the backend.

### 7. Build the Tracker view
Files: `/frontend/src/routes/Tracker.tsx`
Execution: [delegate to ai-engineer]
Done when: You can add, edit, and delete tracker rows in the browser and see them persist after a page refresh.

### 8. Build the Application Detail view
Files: `/frontend/src/routes/ApplicationDetail.tsx`
Execution: [delegate to ai-engineer]
Done when: From one application's page, you can paste a job description, generate a tailored resume with keywords, generate a cover letter draft, and generate a free-response draft, with each result visible and persisted.

### 9. Local run setup
Files: root `README.md`, `/backend/.env.example`
Execution: [delegate to devops-sre-specialist]
Done when: Following the README from a clean clone gets both servers running and generation working end to end, with the Anthropic API key set via a `.env` file (not committed).

## Out of scope (for this v1)

- Parsing uploaded resume files (docx/PDF) — career context is entered as text.
- Real Google Sheets/Excel embedding or sync.
- Multi-user support or authentication.
- Deployment/hosting, Docker, or CI.
- Any auto-submission of applications.
- Fine-grained resume formatting/export (e.g. producing a styled PDF resume) — v1 outputs plain text/Markdown.

## Risks

- **Hallucination despite grounding:** even with career context injected, the AI may invent details not present in the context. Worth a manual review step before treating any generated text as final (this is already the intended use — drafts only). No dedicated QA pass is planned for v1 (see Decisions).
- **ATS keyword quality is unverifiable:** the "top 20 ATS keywords" are the AI's best guess, not derived from an actual ATS; treat as a helpful heuristic, not ground truth.
- **CSV rewrite-on-every-change is single-user/single-machine:** fine for local use now, but concurrent edits (e.g. two browser tabs open) could race and clobber each other; would need a real database or file-locking if this ever needs to run on a server or be shared.
- **API costs:** every generation action is a paid API call; no caching or rate-limiting is built in v1.
