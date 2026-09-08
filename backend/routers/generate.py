from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import career_context
from ai import client as ai_client
from ai import prompts

router = APIRouter(prefix="/generate", tags=["generate"])


class GenerateRequest(BaseModel):
    job_description: str
    question: Optional[str] = None  # required for free-response only


class GeneratedDocument(BaseModel):
    content: str


class KeywordRequest(BaseModel):
    job_description: str


class KeywordsResponse(BaseModel):
    keywords: list[str]


class FitCheckResponse(BaseModel):
    verdict: str
    # computed server-side from the same constant the model was instructed to use, so the
    # frontend doesn't have to duplicate/guess the exact verdict string to style the badge
    is_good_fit: bool
    justification: str


@router.post("/resume/keywords", response_model=KeywordsResponse)
def extract_resume_keywords(body: KeywordRequest):
    keywords = ai_client.extract_ats_keywords(body.job_description)
    return KeywordsResponse(keywords=keywords)


@router.post("/fit-check", response_model=FitCheckResponse)
def check_fit(body: KeywordRequest):
    verdict, justification = ai_client.check_fit(career_context.read_context(), body.job_description)
    return FitCheckResponse(verdict=verdict, is_good_fit=verdict == prompts.FIT_CHECK_GOOD, justification=justification)


@router.post("/free-response", response_model=GeneratedDocument)
def generate_free_response(body: GenerateRequest):
    if not body.question:
        raise HTTPException(status_code=422, detail="question is required for free-response")
    content = ai_client.generate_free_response(
        career_context.read_context(), body.job_description, body.question
    )
    return GeneratedDocument(content=content)
