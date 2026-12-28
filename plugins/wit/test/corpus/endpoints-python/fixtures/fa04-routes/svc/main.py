from fastapi import APIRouter, FastAPI, Request

from .reports import reports
from .webhooks import hooks

app = FastAPI()
v2 = APIRouter(prefix="/v2")


async def ping():
    return "pong"


app.add_api_route("/ping", ping, methods=["GET"])
app.add_api_route("/ready", ping)


@app.api_route("/echo", methods=["GET", "POST"])
async def echo(request: Request):
    return {}


@app.api_route("/anything")
async def anything():
    return {}


@v2.get("/status")
async def status_v2():
    return {"v": 2}


v2.include_router(reports, prefix="/reports")
app.include_router(v2)
app.include_router(hooks)
