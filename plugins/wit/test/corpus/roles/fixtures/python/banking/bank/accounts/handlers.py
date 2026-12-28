from dataclasses import dataclass

from bank.shared.cqrs import CommandHandler, EventHandler


@dataclass
class OpenAccountCmd:
    owner_id: str


@dataclass
class AccountOpened:
    number: str


class OpenAccountHandler(CommandHandler[OpenAccountCmd]):
    def __call__(self, command: OpenAccountCmd) -> None:
        print(command.owner_id)


class AccountOpenedHandler(EventHandler[AccountOpened]):
    def __call__(self, event: AccountOpened) -> None:
        print(event.number)
