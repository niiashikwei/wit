from fastapi import APIRouter

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/")
def read_users(skip: int = 0, limit: int = 100):
    return []


@router.post("/")
def create_user(user_in: dict):
    return user_in


@router.patch("/me")
def update_user_me(user_in: dict):
    return user_in


@router.get("/me")
def read_user_me():
    return {}


@router.delete("/me")
def delete_user_me():
    return {"message": "deleted"}


@router.post("/signup")
def register_user(user_in: dict):
    return user_in


@router.get("/{user_id}")
def read_user_by_id(user_id: int):
    return {}


@router.patch(
    "/{user_id}",
)
def update_user(user_id: int, user_in: dict):
    return user_in
