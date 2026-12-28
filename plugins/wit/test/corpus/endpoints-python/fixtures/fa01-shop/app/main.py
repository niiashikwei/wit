from fastapi import Depends, FastAPI
from fastapi.staticfiles import StaticFiles

from .dependencies import get_token_header
from .routers import items, users
from .routers.orders import router as orders_router
from . import admin

app = FastAPI(title="Shop")

app.mount("/static", StaticFiles(directory="static"), name="static")

app.include_router(users.router)
app.include_router(items.router, prefix="/items", tags=["items"])
app.include_router(orders_router, prefix="/api")
app.include_router(
    admin.router,
    prefix="/admin",
    dependencies=[Depends(get_token_header)],
)


@app.get("/")
async def root():
    return {"message": "Hello Bigger Applications!"}


@app.get("/health", include_in_schema=False)
def health():
    return {"ok": True}
