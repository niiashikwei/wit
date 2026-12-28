from bank.accounts.repository import AccountRepository


class FakeAccountRepository(AccountRepository):
    def __init__(self):
        self.rows = {}

    def get(self, id):
        return self.rows.get(id)

    def by_owner(self, owner_id):
        return []


def test_open():
    assert FakeAccountRepository().get("x") is None
