from typing import Protocol

from fleet.kernel import Repository

from .vehicle import Vehicle


class VehicleRepository(Repository[Vehicle], Protocol):
    def by_vin(self, vin: str) -> Vehicle: ...


class Clock(Protocol):
    def now(self) -> float: ...
