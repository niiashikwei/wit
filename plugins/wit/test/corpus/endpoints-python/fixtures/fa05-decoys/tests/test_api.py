import pytest
from httpx import AsyncClient

from api import api


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_index():
    async with AsyncClient(app=api, base_url="http://test") as ac:
        response = await ac.get("/")
        await ac.post("/pets/", json={"name": "rex"})
    assert response.status_code == 200
