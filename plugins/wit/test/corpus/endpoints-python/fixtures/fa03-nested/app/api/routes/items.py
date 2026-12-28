from fastapi import APIRouter

router = APIRouter(prefix="/items", tags=["items"])


@router.get("/")
def read_items():
    return []


@router.get("/{id}")
def read_item(id: int):
    return {}


@router.post("/")
def create_item(item_in: dict):
    return item_in


@router.put("/{id}")
def update_item(id: int, item_in: dict):
    return item_in


@router.delete("/{id}")
def delete_item(id: int):
    return {"message": "Item deleted successfully"}
