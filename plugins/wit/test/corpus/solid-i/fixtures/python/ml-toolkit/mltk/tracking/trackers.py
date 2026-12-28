import json
import shutil
from pathlib import Path
from typing import Any

import mlflow

from mltk.base.protocols import Tracker


class MlflowTracker(Tracker):
    def __init__(self, experiment: str) -> None:
        mlflow.set_experiment(experiment)
        self._run = mlflow.start_run()

    def log_param(self, key: str, value: Any) -> None:
        mlflow.log_param(key, value)

    def log_metric(self, key: str, value: float, step: int | None = None) -> None:
        mlflow.log_metric(key, value, step=step)

    def log_artifact(self, path: Path) -> None:
        mlflow.log_artifact(str(path))

    def end(self) -> None:
        mlflow.end_run()


class JsonFileTracker(Tracker):
    def __init__(self, folder: Path) -> None:
        self._folder = folder
        self._data: dict[str, Any] = {"params": {}, "metrics": []}

    def log_param(self, key: str, value: Any) -> None:
        self._data["params"][key] = value

    def log_metric(self, key: str, value: float, step: int | None = None) -> None:
        self._data["metrics"].append({"key": key, "value": value, "step": step})

    def log_artifact(self, path: Path) -> None:
        shutil.copy(path, self._folder / path.name)

    def end(self) -> None:
        (self._folder / "run.json").write_text(json.dumps(self._data))


class StdoutTracker(Tracker):
    def log_param(self, key: str, value: Any) -> None:
        print(f"param {key}={value}")

    def log_metric(self, key: str, value: float, step: int | None = None) -> None:
        print(f"metric {key}={value} step={step}")

    def log_artifact(self, path: Path) -> None:
        raise NotImplementedError

    def end(self) -> None:
        pass


class NoopTracker(Tracker):
    def log_param(self, key: str, value: Any) -> None:
        pass

    def log_metric(self, key: str, value: float, step: int | None = None) -> None:
        pass

    def log_artifact(self, path: Path) -> None:
        pass

    def end(self) -> None:
        pass
