from sqlalchemy import select
from sqlalchemy.orm import Session

from clinic.domain.model.patient import Patient, PatientId
from clinic.domain.repositories import PatientRepository


class SqlPatientRepository(PatientRepository):
    def __init__(self, session: Session):
        self.session = session

    def get(self, patient_id: PatientId):
        return self.session.scalars(select(Patient).where(Patient.id == patient_id)).first()

    def add(self, patient: Patient) -> None:
        self.session.add(patient)
