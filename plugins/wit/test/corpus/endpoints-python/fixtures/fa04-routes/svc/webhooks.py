import requests
from fastapi import APIRouter, Request

hooks = APIRouter(prefix="/hooks")
session = requests.Session()


@hooks.post("/github")
async def github(request: Request):
    payload = await request.json()
    session.post("https://ci.example.com/trigger", json=payload)
    return {"ok": True}


@hooks.post("/stripe")
async def stripe(request: Request):
    session.get("https://api.stripe.example/v1/events")
    return {"ok": True}
