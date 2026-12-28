import os
import zipfile

from host.api.contracts import FileSystem, SecretStore


class LocalFileSystem(FileSystem):
    def read(self, path: str) -> bytes:
        with open(path, "rb") as fh:
            return fh.read()

    def write(self, path: str, data: bytes) -> None:
        with open(path, "wb") as fh:
            fh.write(data)

    def listdir(self, path: str) -> list[str]:
        return sorted(os.listdir(path))

    def remove(self, path: str) -> None:
        os.remove(path)

    def stat(self, path: str) -> dict:
        st = os.stat(path)
        return {"size": st.st_size, "mtime": st.st_mtime}


class ZipFileSystem(FileSystem):
    def __init__(self, archive: str) -> None:
        self._zip = zipfile.ZipFile(archive)

    def read(self, path: str) -> bytes:
        return self._zip.read(path)

    def write(self, path: str, data: bytes) -> None:
        raise NotImplementedError("zip archives are opened read-only")

    def listdir(self, path: str) -> list[str]:
        prefix = path.rstrip("/") + "/" if path else ""
        return sorted({n[len(prefix):].split("/")[0] for n in self._zip.namelist() if n.startswith(prefix)})

    def remove(self, path: str) -> None:
        raise NotImplementedError("zip archives are opened read-only")

    def stat(self, path: str) -> dict:
        info = self._zip.getinfo(path)
        return {"size": info.file_size, "mtime": info.date_time}


class HttpFileSystem(FileSystem):
    def __init__(self, session, base: str) -> None:
        self._session = session
        self._base = base

    def read(self, path: str) -> bytes:
        return self._session.get(f"{self._base}/{path}").content

    def write(self, path: str, data: bytes) -> None:
        self._session.put(f"{self._base}/{path}", data=data)

    def listdir(self, path: str) -> list[str]:
        """HTTP has no directory listing."""
        ...

    def remove(self, path: str) -> None:
        self._session.delete(f"{self._base}/{path}")

    def stat(self, path: str) -> dict:
        head = self._session.head(f"{self._base}/{path}")
        return {"size": int(head.headers.get("content-length", 0))}


class EnvSecretStore(SecretStore):
    def get_secret(self, name: str) -> str | None:
        return os.environ.get(name)

    def set_secret(self, name: str, value: str) -> None:
        raise NotImplementedError("the environment is read-only at run time")

    def rotate(self, name: str) -> str:
        raise NotImplementedError


class VaultSecretStore(SecretStore):
    def __init__(self, client, mount: str) -> None:
        self._client = client
        self._mount = mount

    def get_secret(self, name: str) -> str | None:
        data = self._client.secrets.kv.v2.read_secret_version(path=name, mount_point=self._mount)
        return data["data"]["data"].get("value")

    def set_secret(self, name: str, value: str) -> None:
        self._client.secrets.kv.v2.create_or_update_secret(path=name, secret={"value": value}, mount_point=self._mount)

    def rotate(self, name: str) -> str:
        import secrets

        value = secrets.token_urlsafe(32)
        self.set_secret(name, value)
        return value
