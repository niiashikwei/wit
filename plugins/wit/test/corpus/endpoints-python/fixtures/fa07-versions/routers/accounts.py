from fastapi import APIRouter

PREFIX = "/accounts"
router = APIRouter(prefix=PREFIX)


@router.get("")
async def accounts():
    return []


@router.get("/{account_id}")
async def account(account_id: str):
    return {}


@router.post("/{account_id}/close")
async def close(account_id: str):
    return {}


@router.get("/{account_id}/statements/{year:int}")
async def statements(account_id: str, year: int):
    return []
