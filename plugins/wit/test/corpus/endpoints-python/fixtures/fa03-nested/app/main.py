from fastapi import FastAPI

from app.api.main import api_router
from app.core.config import API_V1_STR

app = FastAPI(title="Full stack", openapi_url=f"{API_V1_STR}/openapi.json")

app.include_router(api_router, prefix=API_V1_STR)
