import pytest

from server import app as flask_app


@pytest.fixture
def client():
    flask_app.config["TESTING"] = True
    with flask_app.test_client() as c:
        yield c


def test_index(client):
    assert client.get("/").status_code == 200


def test_post(client):
    rv = client.post("/items", json={"name": "x"})
    assert rv.status_code == 201


def test_put(client):
    assert client.put("/items/1").status_code == 405
