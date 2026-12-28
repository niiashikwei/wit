from fleet.kernel import AggregateRoot, Entity, ValueObject


class Vin(ValueObject):
    def __init__(self, value: str):
        self.value = value


class Mileage(ValueObject):
    def __init__(self, km: int):
        self.km = km


class Engine(Entity):
    def __init__(self, serial: str):
        self.serial = serial


class Vehicle(AggregateRoot):
    def __init__(self, vin: Vin, engine: Engine):
        self.vin = vin
        self.engine = engine
