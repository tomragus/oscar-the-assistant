# Job Application Assistant

A local, single-user job application tracker with AI-assisted resume tailoring, cover
letter drafts, and free-response drafts, all grounded in a stored career-context file.

- **Backend:** FastAPI (`/backend`), CSV-backed tracker (`backend/data/applications.csv`),
  career context stored as Markdown (`backend/data/career_context.md`), AI generation via
  the Anthropic API (`backend/ai/`).
- **Frontend:** Vite + React + TypeScript (`/frontend`).

See `plan.md` for the full build plan, architecture decisions, and out-of-scope items for
v1.

## How to run

Requires Python 3.12+ and Node 18+. Two dev servers run side by side; keep both running
in separate terminals.

### 1. Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv          # skip if .venv already exists
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env
# then edit .env and set ANTHROPIC_API_KEY to a real key from
# https://console.anthropic.com/settings/keys

uvicorn main:app --reload
```

The API is now at `http://localhost:8000`, with interactive docs at
`http://localhost:8000/docs`. `.env` is gitignored and never committed — `.env.example`
is just the template.

### 2. Frontend (Vite + React)

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in a browser.

The frontend is hardcoded to call the backend at `http://localhost:8000`, and the backend's
CORS config only allows requests from `http://localhost:5173`. If you need to run either
server on a different port, update both sides to match (CORS `allow_origins` list in
`backend/main.py`).

### 3. Try it end to end

1. Open `http://localhost:5173`, add a tracker row, and open its detail page.
2. Paste a job description and click generate for a resume, cover letter, or
   free-response draft — each calls the Anthropic API using the key from `backend/.env`
   and saves the result under `backend/data/documents/{application_id}/`.

If `ANTHROPIC_API_KEY` is missing or invalid, generation requests fail with an
authentication error from the Anthropic API rather than hanging — check `.env` first.
