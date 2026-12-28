import re
from collections import Counter
from typing import Iterable, Sequence

from mltk.base.protocols import Tokenizer


class WhitespaceTokenizer(Tokenizer):
    def __init__(self) -> None:
        self._vocab: dict[str, int] = {"<unk>": 0}
        self._inverse = ["<unk>"]

    def encode(self, text: str) -> list[int]:
        return [self._vocab.get(w, 0) for w in text.split()]

    def decode(self, ids: Sequence[int]) -> str:
        return " ".join(self._inverse[i] for i in ids)

    def vocab_size(self) -> int:
        return len(self._inverse)

    def train(self, corpus: Iterable[str]) -> None:
        for w, _ in Counter(w for line in corpus for w in line.split()).most_common():
            self._vocab[w] = len(self._inverse)
            self._inverse.append(w)


class PretrainedBpeTokenizer(Tokenizer):
    def __init__(self, merges: dict[tuple[str, str], int], vocab: dict[str, int]) -> None:
        self._merges = merges
        self._vocab = vocab
        self._inverse = {v: k for k, v in vocab.items()}

    def encode(self, text: str) -> list[int]:
        out = []
        for word in re.findall(r"\w+|\S", text):
            parts = list(word)
            while len(parts) > 1:
                pairs = [(self._merges.get((a, b), 1 << 30), i) for i, (a, b) in enumerate(zip(parts, parts[1:]))]
                rank, i = min(pairs)
                if rank == 1 << 30:
                    break
                parts[i : i + 2] = [parts[i] + parts[i + 1]]
            out.extend(self._vocab.get(p, 0) for p in parts)
        return out

    def decode(self, ids: Sequence[int]) -> str:
        return "".join(self._inverse.get(i, "?") for i in ids)

    def vocab_size(self) -> int:
        return len(self._vocab)

    def train(self, corpus: Iterable[str]) -> None:
        raise NotImplementedError("this tokenizer is loaded pretrained")


class CharTokenizer(Tokenizer):
    def encode(self, text: str) -> list[int]:
        return [ord(c) for c in text]

    def decode(self, ids: Sequence[int]) -> str:
        return "".join(chr(i) for i in ids)

    def vocab_size(self) -> int:
        return 0x110000

    def train(self, corpus: Iterable[str]) -> None:
        pass
