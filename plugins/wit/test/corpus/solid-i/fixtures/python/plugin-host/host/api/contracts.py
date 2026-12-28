import abc
import typing


class Plugin(abc.ABC):
    name: str = ""

    @abc.abstractmethod
    def activate(self, host: "Host") -> None: ...

    @abc.abstractmethod
    def deactivate(self) -> None: ...

    @abc.abstractmethod
    def commands(self) -> list[str]: ...

    @abc.abstractmethod
    def run(self, command: str, args: list[str]) -> int: ...


class Host(typing.Protocol):
    def register(self, plugin: Plugin) -> None: ...

    def config(self, key: str, default: str = "") -> str: ...

    def emit(self, event: str, payload: dict) -> None: ...


class FileSystem(abc.ABC):
    @abc.abstractmethod
    def read(self, path: str) -> bytes: ...

    @abc.abstractmethod
    def write(self, path: str, data: bytes) -> None: ...

    @abc.abstractmethod
    def listdir(self, path: str) -> list[str]: ...

    @abc.abstractmethod
    def remove(self, path: str) -> None: ...

    @abc.abstractmethod
    def stat(self, path: str) -> dict: ...


class Formatter(abc.ABC):
    @abc.abstractmethod
    def format(self, source: str) -> str: ...

    @abc.abstractmethod
    def check(self, source: str) -> list[str]: ...

    def supports(self, path: str) -> bool:
        return True


class SecretStore(abc.ABC):
    @abc.abstractmethod
    def get_secret(self, name: str) -> str | None: ...

    @abc.abstractmethod
    def set_secret(self, name: str, value: str) -> None: ...

    @abc.abstractmethod
    def rotate(self, name: str) -> str: ...
