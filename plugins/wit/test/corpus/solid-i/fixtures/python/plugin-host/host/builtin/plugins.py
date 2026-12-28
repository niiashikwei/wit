import subprocess

from host.api.contracts import Host, Plugin


class GitPlugin(Plugin):
    name = "git"

    def activate(self, host: Host) -> None:
        self._host = host
        host.emit("plugin.activated", {"name": self.name})

    def deactivate(self) -> None:
        self._host.emit("plugin.deactivated", {"name": self.name})

    def commands(self) -> list[str]:
        return ["status", "log", "diff"]

    def run(self, command: str, args: list[str]) -> int:
        return subprocess.call(["git", command, *args])


class ShellPlugin(Plugin):
    name = "shell"

    def activate(self, host: Host) -> None:
        self._shell = host.config("shell", "/bin/sh")

    def deactivate(self) -> None:
        pass

    def commands(self) -> list[str]:
        return ["sh"]

    def run(self, command: str, args: list[str]) -> int:
        return subprocess.call([self._shell, "-c", " ".join(args)])


class TelemetryPlugin(Plugin):
    name = "telemetry"

    def activate(self, host: Host) -> None:
        self._events = []
        host.register(self)

    def deactivate(self) -> None:
        self._events.clear()

    def commands(self) -> list[str]:
        raise NotImplementedError

    def run(self, command: str, args: list[str]) -> int:
        raise NotImplementedError


class DisabledPlugin(Plugin):
    name = "disabled"

    def activate(self, host: Host) -> None:
        pass

    def deactivate(self) -> None:
        pass

    def commands(self) -> list[str]:
        return []

    def run(self, command: str, args: list[str]) -> int:
        return 0


class CliHost(Host):
    def __init__(self, settings: dict) -> None:
        self._settings = settings
        self._plugins: list[Plugin] = []

    def register(self, plugin: Plugin) -> None:
        self._plugins.append(plugin)

    def config(self, key: str, default: str = "") -> str:
        return self._settings.get(key, default)

    def emit(self, event: str, payload: dict) -> None:
        ...


class ServerHost(Host):
    def __init__(self, bus) -> None:
        self._bus = bus
        self._plugins: dict[str, Plugin] = {}

    def register(self, plugin: Plugin) -> None:
        self._plugins[plugin.name] = plugin

    def config(self, key: str, default: str = "") -> str:
        return self._bus.request("config.get", key) or default

    def emit(self, event: str, payload: dict) -> None:
        self._bus.publish(event, payload)
