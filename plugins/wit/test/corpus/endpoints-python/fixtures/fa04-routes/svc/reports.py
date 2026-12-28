from fastapi import APIRouter

reports = APIRouter(prefix="/r")


@reports.get("/daily")
def daily():
    return []


@reports.get("/monthly/{year}/{month}")
def monthly(year: int, month: int):
    return []


@reports.post("/export", status_code=202)
def export():
    return {"queued": True}
