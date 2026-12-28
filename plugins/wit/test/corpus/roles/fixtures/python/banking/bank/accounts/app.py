from bank.shared import ddd
from bank.shared.ddd import ApplicationService

from .repository import AccountRepository


class OpenAccount(ApplicationService):
    def __init__(self, accounts: AccountRepository):
        self.accounts = accounts


class CloseAccount(ddd.ApplicationService):
    def __init__(self, accounts: AccountRepository):
        self.accounts = accounts
