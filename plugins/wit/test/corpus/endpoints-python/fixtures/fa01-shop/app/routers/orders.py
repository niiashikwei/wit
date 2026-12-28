from fastapi import APIRouter, status

from ..services import payments

router = APIRouter(prefix="/orders", tags=["orders"])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_order(order: dict):
    charge = payments.charge(order["total"])
    return {"id": 1, "charge": charge}


@router.get("")
async def list_orders(limit: int = 20):
    return []


@router.get("/{order_id}/lines/{line_no}")
async def order_line(order_id: int, line_no: int):
    return {"order": order_id, "line": line_no}


@router.patch("/{order_id}")
async def patch_order(order_id: int, body: dict):
    """Partially update an order.

    Example::

        @router.patch("/orders/{order_id}/notes")
        def handler(...): ...
    """
    return body
