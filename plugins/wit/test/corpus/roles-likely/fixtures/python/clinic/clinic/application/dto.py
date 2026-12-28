from dataclasses import dataclass
from datetime import datetime


@dataclass
class BookingRequest:
    patient_id: str
    doctor_id: str
    start: datetime
    minutes: int = 15


@dataclass
class PatientView:
    id: str
    name: str
