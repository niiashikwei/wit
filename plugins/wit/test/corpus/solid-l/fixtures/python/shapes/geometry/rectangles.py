"""Axis-aligned rectangles and the shapes built on them."""
from dataclasses import dataclass


class Rectangle:
    def __init__(self, width: float, height: float) -> None:
        self.width = width
        self.height = height

    def set_width(self, width: float) -> None:
        if width <= 0:
            raise ValueError("width must be positive")
        self.width = width

    def set_height(self, height: float) -> None:
        if height <= 0:
            raise ValueError("height must be positive")
        self.height = height

    def area(self) -> float:
        return self.width * self.height

    def scale(self, k: float) -> "Rectangle":
        return Rectangle(self.width * k, self.height * k)


class Square(Rectangle):
    def __init__(self, side: float) -> None:
        super().__init__(side, side)

    def set_width(self, width: float) -> None:
        raise NotImplementedError("a square's sides change together; use resize()")

    def set_height(self, height: float) -> None:
        raise NotImplementedError("a square's sides change together; use resize()")

    def resize(self, side: float) -> None:
        self.width = self.height = side


class Canvas(Rectangle):
    def __init__(self, width: float, height: float, dpi: int = 96) -> None:
        pass

    def scale(self, k: float) -> "Canvas":
        scaled = super().scale(k)
        return Canvas(scaled.width, scaled.height, self.dpi)


@dataclass
class Money:
    amount: int
    currency: str

    def __eq__(self, other: object) -> bool:
        return isinstance(other, Money) and (self.amount, self.currency) == (other.amount, other.currency)


class Price(Money):
    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Price):
            return NotImplemented
        return super().__eq__(other)
