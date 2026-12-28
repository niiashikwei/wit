from fastapi import FastAPI

from routers import accounts
from settings import V1, V2

app = FastAPI()

app.include_router(accounts.router, prefix=V1)
app.include_router(accounts.router, prefix=V2, deprecated=False)
