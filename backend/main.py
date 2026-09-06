from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# load backend/.env (e.g. ANTHROPIC_API_KEY) before anything reads os.environ
load_dotenv()

from routers import applications, context, documents, generate, master_resume

app = FastAPI(title="Job Application Assistant API")

# frontend runs on Vite's default dev port; local-only tool, so a wide-open
# localhost origin list is fine here.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(applications.router)
app.include_router(context.router)
app.include_router(generate.router)
app.include_router(documents.router)
app.include_router(master_resume.router)


@app.get("/health")
def health():
    return {"status": "ok"}
