import json

from host.api.contracts import Formatter


class JsonFormatter(Formatter):
    def format(self, source: str) -> str:
        return json.dumps(json.loads(source), indent=2) + "\n"

    def check(self, source: str) -> list[str]:
        try:
            json.loads(source)
            return []
        except json.JSONDecodeError as e:
            return [str(e)]

    def supports(self, path: str) -> bool:
        return path.endswith(".json")


class YamlFormatter(Formatter):
    def format(self, source: str) -> str:
        import yaml

        return yaml.safe_dump(yaml.safe_load(source), sort_keys=False)

    def check(self, source: str) -> list[str]:
        raise NotImplementedError

    def supports(self, path: str) -> bool:
        return path.endswith((".yml", ".yaml"))


class PassthroughFormatter(Formatter):
    def format(self, source: str) -> str:
        return source

    def check(self, source: str) -> list[str]:
        return []


class SqlFormatter(Formatter):
    def format(self, source: str) -> str:
        import sqlparse

        return sqlparse.format(source, reindent=True, keyword_case="upper")

    def check(self, source: str) -> list[str]:
        # TODO: raise NotImplementedError once a linter is wired in
        return [] if source.strip().endswith(";") else ["statement does not end with ;"]
