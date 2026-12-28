from fleet.kernel import DomainEvent, DomainService


class ServiceDue(DomainEvent):
    def __init__(self, vin: str):
        self.vin = vin


class MaintenancePlanner(DomainService):
    def next_service(self, vehicle):
        return vehicle
