from dataclasses import dataclass
from datetime import date
from uuid import UUID, uuid4


@dataclass(frozen=True)
class PatientId:
    value: UUID

    @classmethod
    def new(cls) -> "PatientId":
        return cls(uuid4())


class Patient:
    def __init__(self, patient_id: PatientId, name: str, born: date):
        self.id = patient_id
        self.name = name
        self.born = born
        self.allergies: list[str] = []

    def record_allergy(self, substance: str) -> None:
        if substance not in self.allergies:
            self.allergies.append(substance)
