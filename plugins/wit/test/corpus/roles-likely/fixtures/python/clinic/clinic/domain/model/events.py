from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class AppointmentBooked:
    appointment_id: str
    at: datetime


@dataclass(frozen=True)
class AppointmentCancelled:
    appointment_id: str
    reason: str
