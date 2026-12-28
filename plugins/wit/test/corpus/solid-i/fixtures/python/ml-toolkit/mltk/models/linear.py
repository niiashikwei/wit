import json
import pickle
from pathlib import Path
from typing import Sequence

from mltk.base.protocols import Model


class LinearRegression(Model):
    def __init__(self) -> None:
        self.weights: list[float] = []
        self.bias = 0.0

    def fit(self, X, y):
        n = len(X[0])
        self.weights = [0.0] * n
        for _ in range(200):
            for xi, yi in zip(X, y):
                err = sum(w * v for w, v in zip(self.weights, xi)) + self.bias - yi
                self.weights = [w - 0.01 * err * v for w, v in zip(self.weights, xi)]
                self.bias -= 0.01 * err
        return self

    def predict(self, X):
        return [sum(w * v for w, v in zip(self.weights, x)) + self.bias for x in X]

    def save(self, path: Path) -> None:
        path.write_text(json.dumps({"w": self.weights, "b": self.bias}))

    def load(self, path: Path) -> "LinearRegression":
        data = json.loads(path.read_text())
        self.weights, self.bias = data["w"], data["b"]
        return self

    def explain(self, x: Sequence[float]) -> dict[str, float]:
        return {f"x{i}": w * v for i, (w, v) in enumerate(zip(self.weights, x))}


class KNNRegressor(Model):
    def __init__(self, k: int = 5) -> None:
        self.k = k
        self._X: list = []
        self._y: list = []

    def fit(self, X, y):
        self._X, self._y = list(X), list(y)
        return self

    def predict(self, X):
        out = []
        for x in X:
            dist = sorted(range(len(self._X)), key=lambda i: sum((a - b) ** 2 for a, b in zip(self._X[i], x)))
            out.append(sum(self._y[i] for i in dist[: self.k]) / self.k)
        return out

    def save(self, path: Path) -> None:
        with path.open("wb") as fh:
            pickle.dump((self.k, self._X, self._y), fh)

    def load(self, path: Path) -> "KNNRegressor":
        with path.open("rb") as fh:
            self.k, self._X, self._y = pickle.load(fh)
        return self

    def explain(self, x):
        raise NotImplementedError("KNN has no feature attributions")


class OnnxModel(Model):
    """Inference only: an exported graph can't be trained here."""

    def __init__(self, session=None) -> None:
        self._session = session

    def fit(self, X, y):
        raise NotImplementedError("ONNX models are trained elsewhere")

    def predict(self, X):
        name = self._session.get_inputs()[0].name
        return self._session.run(None, {name: X})[0].tolist()

    def save(self, path: Path) -> None:
        raise NotImplementedError

    def load(self, path: Path) -> "OnnxModel":
        import onnxruntime

        self._session = onnxruntime.InferenceSession(str(path))
        return self

    def explain(self, x):
        raise NotImplementedError


class MeanBaseline(Model):
    def __init__(self) -> None:
        self.mean = 0.0

    def fit(self, X, y):
        self.mean = sum(y) / len(y)
        return self

    def predict(self, X):
        return [self.mean] * len(X)

    def save(self, path: Path) -> None:
        path.write_text(str(self.mean))

    def load(self, path: Path) -> "MeanBaseline":
        self.mean = float(path.read_text())
        return self

    def explain(self, x):
        return {}


class EnsembleBase(Model):
    """Averages member models; subclasses choose the members."""

    members: list[Model] = []

    def predict(self, X):
        preds = [m.predict(X) for m in self.members]
        return [sum(col) / len(col) for col in zip(*preds)]

    def explain(self, x):
        raise NotImplementedError


class BaggedLinear(EnsembleBase):
    def __init__(self, n: int = 5) -> None:
        self.members = [LinearRegression() for _ in range(n)]

    def fit(self, X, y):
        for m in self.members:
            m.fit(X, y)
        return self

    def save(self, path: Path) -> None:
        raise NotImplementedError

    def load(self, path: Path) -> "BaggedLinear":
        raise NotImplementedError
