from sqlalchemy import select
from sqlalchemy.orm import Session

from clinic.domain.model.appointment import Appointment
from clinic.domain.repositories import AppointmentRepository


class SqlAppointmentRepository(AppointmentRepository):
    def __init__(self, session: Session):
        self.session = session

    def get(self, appointment_id):
        return self.session.get(Appointment, appointment_id)

    def for_doctor(self, doctor_id):
        return self.session.scalars(select(Appointment).where(Appointment.doctor_id == doctor_id))

    def add(self, appointment):
        self.session.add(appointment)
