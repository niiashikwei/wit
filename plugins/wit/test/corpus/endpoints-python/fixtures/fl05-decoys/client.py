import requests

BASE = "https://api.example.com"
s = requests.Session()


def fetch_user(uid):
    return requests.get(f"{BASE}/users/{uid}").json()


def create_user(data):
    return s.post(BASE + "/users", json=data)


def remove(uid):
    return requests.delete(f"{BASE}/users/{uid}")
