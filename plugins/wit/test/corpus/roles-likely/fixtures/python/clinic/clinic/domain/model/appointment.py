from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID


@dataclass(frozen=True)
class AppointmentId:
    value: UUID


@dataclass(frozen=True)
class TimeSlot:
    start: datetime
    minutes: int

    @property
    def end(self) -> datetime:
        return self.start + timedelta(minutes=self.minutes)

    def overlaps(self, other: TimeSlot) -> bool:
        return self.start < other.end and other.start < self.end


class Appointment:
    def __init__(self, appointment_id: AppointmentId, patient_id, doctor_id, slot: TimeSlot):
        self.id = appointment_id
        self.patient_id = patient_id
        self.doctor_id = doctor_id
        self.slot = slot
        self.cancelled = False

    def cancel(self) -> None:
        if self.cancelled:
            raise ValueError("already cancelled")
        self.cancelled = True
