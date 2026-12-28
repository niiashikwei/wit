from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_accounts():
    assert client.get("/v1/accounts").status_code == 200


def test_close():
    assert client.post("/v2/accounts/1/close").status_code == 200
