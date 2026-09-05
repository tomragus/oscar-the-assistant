# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

This repository is pre-scaffold. There is no backend, frontend, build system, or test suite yet — only planning and personal reference material:

- `plan.md` — the build plan for a "Job Application Assistant Dashboard": a local FastAPI + React app to track job applications (CSV-backed) and generate AI-tailored resumes, cover letters, and free-response drafts grounded in a stored career-context file. Read this file for the intended architecture, storage decisions, and step-by-step build order before starting implementation.
- `Job Application Tracker.xlsx` — the user's existing spreadsheet; its columns are the source of truth for the tracker schema described in `plan.md`.
- `Tom_Ragus_Resume_Master.docx` — the user's master resume, intended as seed content for the "career context" the app will use for AI generation.

Once the scaffold in `plan.md` (Step 1 onward) is implemented, this file should be rewritten to cover actual build/lint/test commands and real architecture (backend/frontend layout, the shared AI generation module, CSV storage layer) rather than the plan.
