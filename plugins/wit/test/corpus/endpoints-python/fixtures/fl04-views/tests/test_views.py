from app import app


def test_index():
    with app.test_client() as c:
        assert c.get("/index").status_code == 200
        assert c.post("/contact", data={"msg": "hi"}).status_code == 200
        assert c.head("/api/v1/time").status_code == 200
