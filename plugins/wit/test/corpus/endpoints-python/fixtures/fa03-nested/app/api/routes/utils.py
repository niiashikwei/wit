import httpx
from fastapi import APIRouter

router = APIRouter(prefix="/utils", tags=["utils"])


@router.post("/test-email/", status_code=201)
def test_email(email_to: str):
    httpx.post("https://mail.example.com/send", json={"to": email_to})
    return {"message": "Test email sent"}


@router.get("/health-check/")
async def health_check() -> bool:
    return True
