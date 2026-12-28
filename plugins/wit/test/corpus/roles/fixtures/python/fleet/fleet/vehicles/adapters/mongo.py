from pymongo import MongoClient

from fleet.vehicles.domain.ports import VehicleRepository


class MongoVehicleRepository(VehicleRepository):
    def __init__(self, client: MongoClient):
        self.collection = client.fleet.vehicles

    def by_vin(self, vin: str):
        return self.collection.find_one({"vin": vin})
