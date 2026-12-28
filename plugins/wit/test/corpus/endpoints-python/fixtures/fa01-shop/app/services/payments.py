import requests

API = "https://payments.example.com"


def charge(amount):
    r = requests.post(f"{API}/charges", json={"amount": amount}, timeout=5)
    r.raise_for_status()
    return requests.get(f"{API}/charges/{r.json()['id']}", timeout=5).json()
