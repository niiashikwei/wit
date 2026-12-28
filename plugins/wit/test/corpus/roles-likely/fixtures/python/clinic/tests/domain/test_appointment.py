from datetime import datetime

from clinic.domain.model.appointment import TimeSlot


class StubDoctorRepository:
    def __init__(self, doctor=None):
        self.doctor = doctor

    def get(self, doctor_id):
        return self.doctor


class FakeClock:
    def __init__(self, now: datetime):
        self._now = now

    def now(self) -> datetime:
        return self._now


def test_slots_overlap():
    clock = FakeClock(datetime(2026, 1, 5, 9))
    assert TimeSlot(clock.now(), 30).overlaps(TimeSlot(clock.now(), 15))
    assert StubDoctorRepository().get("d") is None
