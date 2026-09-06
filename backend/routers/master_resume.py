from fastapi import APIRouter
from pydantic import BaseModel

import master_resume

router = APIRouter(prefix="/master-resume", tags=["master-resume"])


class MasterResume(BaseModel):
    text: str


@router.get("", response_model=MasterResume)
def get_master_resume():
    return MasterResume(text=master_resume.read_resume())


@router.put("", response_model=MasterResume)
def put_master_resume(resume: MasterResume):
    master_resume.write_resume(resume.text)
    return MasterResume(text=resume.text)
