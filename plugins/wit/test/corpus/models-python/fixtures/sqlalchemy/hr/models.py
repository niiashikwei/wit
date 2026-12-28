from sqlalchemy import Column, Date, ForeignKey, Integer, Numeric, String
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import declarative_base

Base = declarative_base()


class AuditMixin:
    created_by = Column(String(50))
    updated_by = Column(String(50))


class BaseModel(Base):
    __abstract__ = True

    id = Column(Integer, primary_key=True)
    version = Column(Integer, nullable=False, default=1)


class Department(BaseModel):
    __tablename__ = "departments"

    name = Column(String(100), unique=True)
    budget = Column(Numeric(14, 2))


class Employee(AuditMixin, BaseModel):
    __tablename__ = "employee"

    name = Column(String(100))
    type = Column(String(20))
    department_id = Column(Integer, ForeignKey("departments.id"))
    hired_on = Column(Date)

    __mapper_args__ = {
        "polymorphic_identity": "employee",
        "polymorphic_on": type,
    }

    @hybrid_property
    def display_name(self):
        return self.name.title()


class Engineer(Employee):
    __tablename__ = "engineer"

    id = Column(Integer, ForeignKey("employee.id"), primary_key=True)
    primary_language = Column(String(50))

    __mapper_args__ = {"polymorphic_identity": "engineer"}


class Manager(Employee):
    reports_count = Column(Integer, default=0)
    level = Column(String(10))

    __mapper_args__ = {"polymorphic_identity": "manager"}


class Contractor(Employee):
    agency = Column(String(100))

    __mapper_args__ = {"polymorphic_identity": "contractor"}


class Payslip(Base):
    __tablename__ = "payslips"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey(Employee.id), nullable=False)
    period = Column(Date, nullable=False)
    gross = Column(Numeric(12, 2))

    def __repr__(self):
        return f"<Payslip {self.employee_id} {self.period}>"
