import json
from urllib.request import urlopen


class FxService:
    def rate(self, base: str, quote: str) -> float:
        with urlopen(f"https://fx.example/{base}/{quote}") as resp:
            return json.load(resp)["rate"]
