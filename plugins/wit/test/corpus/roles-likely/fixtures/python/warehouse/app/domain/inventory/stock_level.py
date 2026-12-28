from dataclasses import dataclass


@dataclass(frozen=True)
class StockLevel:
    on_hand: int

    def add(self, qty: int) -> "StockLevel":
        return StockLevel(self.on_hand + qty)

    def remove(self, qty: int) -> "StockLevel":
        if qty > self.on_hand:
            raise ValueError("not enough stock")
        return StockLevel(self.on_hand - qty)
