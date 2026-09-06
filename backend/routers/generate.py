from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import career_context
import master_resume
from ai import client as ai_client

router = APIRouter(prefix="/generate", tags=["generate"])


class GenerateRequest(BaseModel):
    job_description: str
    question: Optional[str] = None  # required for free-response only


class GeneratedDocument(BaseModel):
    content: str


@router.post("/resume", response_model=GeneratedDocument)
def generate_resume(body: GenerateRequest):
    content = ai_client.generate_resume(
        master_resume.read_resume(), career_context.read_context(), body.job_description
    )
    return GeneratedDocument(content=content)


@router.post("/cover-letter", response_model=GeneratedDocument)
def generate_cover_letter(body: GenerateRequest):
    content = ai_client.generate_cover_letter(career_context.read_context(), body.job_description)
    return GeneratedDocument(content=content)


@router.post("/free-response", response_model=GeneratedDocument)
def generate_free_response(body: GenerateRequest):
    if not body.question:
        raise HTTPException(status_code=422, detail="question is required for free-response")
    content = ai_client.generate_free_response(
        career_context.read_context(), body.job_description, body.question
    )
    return GeneratedDocument(content=content)
