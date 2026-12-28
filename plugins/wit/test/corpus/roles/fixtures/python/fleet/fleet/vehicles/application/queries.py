from fleet.kernel import Query, QueryHandler


class VehicleByVin(Query):
    def __init__(self, vin: str):
        self.vin = vin


class VehicleByVinHandler(QueryHandler):
    def handle(self, query: VehicleByVin):
        return query.vin
