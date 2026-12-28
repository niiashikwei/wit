from fleet.kernel import Command, CommandHandler


class RegisterVehicle(Command):
    def __init__(self, vin: str):
        self.vin = vin


class RegisterVehicleHandler(CommandHandler):
    def handle(self, command: RegisterVehicle) -> None:
        print(command.vin)


class ScheduleServiceHandler(CommandHandler):
    def handle(self, command) -> None:
        print(command)
