"""Lookalikes of FastAPI routes that are none.

A route is declared like this::

    @app.get("/items/{item_id}")
    async def read_item(item_id: int): ...

and included with ``app.include_router(router, prefix="/v1")``.
"""
import functools

import aiohttp
import httpx
import requests
from fastapi import FastAPI

from .vendor import Router

app = FastAPI()
legacy = Router()
settings = {"/health": True}


@app.on_event("shutdown")
async def shutdown():
    """Close pools; the probe is @app.get("/healthz")."""
    async with aiohttp.ClientSession() as http:
        await http.get("https://status.example.com/ping")


@legacy.get("/legacy/items")
def legacy_items():
    return []


@functools.lru_cache(maxsize=None)
def cached():
    return requests.put("https://cache.example.com/warm").ok


# @app.post("/items")
# async def create_item(): ...

#@app.delete("/items/{id}")


class Repo:
    def get(self, path):
        return settings.get(path)

    def delete(self, path):
        return settings.pop(path, None)


repo = Repo()


@app.get("/health")
async def health():
    return {"ok": repo.get("/health")}


@app.post("/echo")
async def echo(body: dict):
    return body


def outbound():
    requests.delete("https://api.example.com/items/1")
    requests.patch("https://api.example.com/items/1", json={})
    requests.head("https://api.example.com/")
    requests.options("https://api.example.com/")
    httpx.get("https://api.example.com/items")
    with httpx.Client() as c:
        c.put("https://api.example.com/items/2", json={})
    return repo.delete("/health")


ROUTES_DOC = '''
@app.put("/items/{id}")
def update(): ...
'''
TEMPLATE = "@router.get('/users')"
