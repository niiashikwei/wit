from ..model.appointment import Appointment, TimeSlot
from ..model.doctor import Doctor


class SchedulingService:
    """Decides whether a doctor can take a slot, given the appointments already booked."""

    def can_book(self, doctor: Doctor, slot: TimeSlot, booked: list[Appointment]) -> bool:
        if not doctor.works_on(slot.start.weekday()):
            return False
        return not any(a.slot.overlaps(slot) for a in booked if not a.cancelled)
