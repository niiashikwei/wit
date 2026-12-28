import requests


class InsuranceService:
    def __init__(self, base_url: str, api_key: str):
        self.base_url = base_url
        self.session = requests.Session()
        self.session.headers["X-Api-Key"] = api_key

    def is_covered(self, policy_number: str, procedure: str) -> bool:
        r = self.session.get(f"{self.base_url}/coverage/{policy_number}", params={"procedure": procedure}, timeout=5)
        r.raise_for_status()
        return r.json()["covered"]
