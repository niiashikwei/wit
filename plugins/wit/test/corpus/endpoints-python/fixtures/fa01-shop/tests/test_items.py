from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_read_items():
    response = client.get("/items/", headers={"X-Token": "coneofsilence"})
    assert response.status_code == 200


def test_create_order():
    response = client.post("/api/orders", json={"total": 3})
    assert response.status_code == 201


def test_delete_missing():
    response = client.delete("/items/nope")
    assert response.status_code == 204
