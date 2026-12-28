from dataclasses import dataclass, field
from enum import Enum
from uuid import UUID


class Specialty(Enum):
    GENERAL = "general"
    PAEDIATRICS = "paediatrics"
    CARDIOLOGY = "cardiology"


@dataclass(frozen=True)
class DoctorId:
    value: UUID


@dataclass
class Doctor:
    id: DoctorId
    name: str
    specialty: Specialty
    working_days: set[int] = field(default_factory=lambda: {0, 1, 2, 3, 4})

    def works_on(self, weekday: int) -> bool:
        return weekday in self.working_days
