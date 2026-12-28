from protean.core.application_service import BaseApplicationService
from protean.core.domain_service import BaseDomainService


class ShippingCalculator(BaseDomainService):
    def cost(self, order):
        return 5


class OrderingService(BaseApplicationService):
    def place(self, order_id):
        return order_id
