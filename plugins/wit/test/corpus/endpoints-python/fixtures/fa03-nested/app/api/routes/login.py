from fastapi import APIRouter

router = APIRouter(tags=["login"])


@router.post("/login/access-token")
def login_access_token(form_data: dict):
    return {"access_token": "x"}


@router.post("/login/test-token")
def test_token(current_user: dict):
    return current_user


@router.post("/password-recovery/{email}")
def recover_password(email: str):
    return {"message": "sent"}


@router.post("/reset-password/")
def reset_password(body: dict):
    return {"message": "ok"}
