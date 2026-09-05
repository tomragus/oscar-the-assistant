from fastapi import APIRouter
from pydantic import BaseModel

import career_context

router = APIRouter(prefix="/context", tags=["context"])


class Context(BaseModel):
    text: str


@router.get("", response_model=Context)
def get_context():
    return Context(text=career_context.read_context())


@router.put("", response_model=Context)
def put_context(context: Context):
    career_context.write_context(context.text)
    return Context(text=context.text)
