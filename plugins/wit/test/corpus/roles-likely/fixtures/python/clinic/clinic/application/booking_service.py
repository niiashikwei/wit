from uuid import uuid4

from clinic.domain.model.appointment import Appointment, AppointmentId, TimeSlot
from clinic.domain.repositories import AppointmentRepository, DoctorRepository
from clinic.domain.services.scheduling_service import SchedulingService

from .dto import BookingRequest


class BookingService:
    def __init__(self, appointments: AppointmentRepository, doctors: DoctorRepository, scheduling: SchedulingService):
        self.appointments = appointments
        self.doctors = doctors
        self.scheduling = scheduling

    def book(self, request: BookingRequest) -> str:
        doctor = self.doctors.get(request.doctor_id)
        slot = TimeSlot(request.start, request.minutes)
        if doctor is None or not self.scheduling.can_book(doctor, slot, list(self.appointments.for_doctor(doctor.id))):
            raise ValueError("slot not available")
        appointment = Appointment(AppointmentId(uuid4()), request.patient_id, doctor.id, slot)
        self.appointments.add(appointment)
        return str(appointment.id.value)
