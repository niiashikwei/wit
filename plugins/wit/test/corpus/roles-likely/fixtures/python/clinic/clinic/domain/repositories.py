from abc import ABC, abstractmethod
from typing import Iterable, Optional, Protocol

from .model.appointment import Appointment, AppointmentId
from .model.doctor import Doctor, DoctorId
from .model.patient import Patient, PatientId


class PatientRepository(ABC):
    @abstractmethod
    def get(self, patient_id: PatientId) -> Optional[Patient]: ...

    @abstractmethod
    def add(self, patient: Patient) -> None: ...


class AppointmentRepository(ABC):
    @abstractmethod
    def get(self, appointment_id: AppointmentId) -> Optional[Appointment]: ...

    @abstractmethod
    def for_doctor(self, doctor_id: DoctorId) -> Iterable[Appointment]: ...

    @abstractmethod
    def add(self, appointment: Appointment) -> None: ...


class DoctorRepository(Protocol):
    def get(self, doctor_id: DoctorId) -> Optional[Doctor]: ...
