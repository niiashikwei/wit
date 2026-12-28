from datetime import date

from clinic.domain.model.patient import Patient, PatientId
from clinic.domain.repositories import PatientRepository

from .dto import PatientView


class PatientService:
    def __init__(self, patients: PatientRepository):
        self.patients = patients

    def register(self, name: str, born: date) -> PatientView:
        patient = Patient(PatientId.new(), name, born)
        self.patients.add(patient)
        return PatientView(id=str(patient.id.value), name=patient.name)
