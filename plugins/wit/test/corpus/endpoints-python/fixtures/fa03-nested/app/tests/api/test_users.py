def test_get_users_superuser_me(client, superuser_token_headers):
    r = client.get("/api/v1/users/me", headers=superuser_token_headers)
    assert r.status_code == 200


def test_create_user_new_email(client, superuser_token_headers):
    r = client.post("/api/v1/users/", headers=superuser_token_headers, json={"email": "a@b.c"})
    assert 200 <= r.status_code < 300


def test_delete_me(client, normal_user_token_headers):
    r = client.delete("/api/v1/users/me", headers=normal_user_token_headers)
    assert r.status_code == 200
