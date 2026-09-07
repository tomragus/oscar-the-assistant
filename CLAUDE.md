# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A local, single-user Job Application Assistant: a FastAPI backend + Vite/React/TypeScript
frontend for tracking job applications (CSV-backed) and generating AI-tailored resumes,
cover letters, and free-response drafts, grounded in a stored career-context file. Original
out-of-scope decisions (no auth, no DB, no deployment, no resume-file parsing) still hold as
of this writing.

## Commands

Backend (from `backend/`, with `.venv` activated):
```bash
uvicorn main:app --reload        # dev server at http://localhost:8000, docs at /docs
```
There is no backend lint/test config yet — no pytest suite, no linter configured.

Frontend (from `frontend/`):
```bash
npm run dev       # Vite dev server at http://localhost:5173
npm run build     # tsc -b && vite build
npm run lint      # oxlint
```
There is no frontend test suite yet.

Both dev servers must run side by side. The frontend is hardcoded to call the backend at
`http://localhost:8000` (`frontend/src/api.ts`, overridable via `VITE_API_URL`); the
backend's CORS in `backend/main.py` only allows `localhost:5173`/`127.0.0.1:5173`. Changing
one port requires updating the other.

`backend/.env` (gitignored, copy from `.env.example`) must set `ANTHROPIC_API_KEY` — all
generation endpoints call the Anthropic API directly and fail with an auth error if it's
missing/invalid rather than hanging.

## Architecture

**Storage is flat files, no database.** Everything lives under `backend/data/`:
- `applications.csv` — the tracker, read/written wholesale on every request via
  `backend/csv_store.py`. Column order matches the original spreadsheet
  (`Job Application Tracker.xlsx`) so the file can still be opened directly in Excel. A
  `threading.Lock` in `csv_store.py` guards read-modify-write within one process; this is a
  known single-process/single-machine limitation, not a real concurrency solution.
- `career_context.md` and `master_resume.md` — plain Markdown, each behind a matching
  read/write module (`backend/career_context.py`, `backend/master_resume.py`). These are
  two distinct grounding sources: **master resume** is the condensed baseline resume that
  generation *reshapes*; **career context** is fuller, expository detail on each role that
  generation can *pull from* even if it was condensed out of the master resume. Don't
  collapse these into one file or treat them as interchangeable.
- `documents/{application_id}/{resume,cover_letter,free_response}.md` — generated output
  per application, saved via `backend/routers/documents.py`.

**AI generation funnels through one module.** `backend/ai/client.py` is the only place that
talks to the Anthropic API (model + token config live here); `backend/ai/prompts.py` is the
only place prompt text is built. Every generated document type (resume, cover letter,
free-response) shares `prompts.BASE_SYSTEM`, which injects the grounding context and
instructs the model not to fabricate facts not present in it. When adding a new generation
type or changing how context is injected, change it here — routers should stay thin
pass-throughs (see `backend/routers/generate.py`) that call `ai.client` and never construct
prompts themselves or call the Anthropic SDK directly.

**Backend routers are grouped by resource**, each owning one `APIRouter` mounted in
`backend/main.py`: `applications` (CRUD on tracker rows), `context` (career context
get/put), `master_resume` (master resume get/put), `generate` (the four AI generation
endpoints, including ATS keyword extraction), `documents` (per-application
generated-document get/save, plus the persisted tailoring draft and .docx export). Pydantic
models for request/response shapes live next to their router, not in a shared schema file.

**Frontend is a single-page app**, not multi-route.
`frontend/src/App.tsx` holds top-level state (`activeApplication`, generated docs by
application id) and composes two components: `SpreadsheetTable` (the tracker grid) and
`TailoringPanel` (job description input + generate actions for the active application).
All backend calls go through the typed `api` object in `frontend/src/api.ts` — add new
backend calls there rather than calling `fetch` directly from components.
