import os
import string

from jinja2 import Environment, FileSystemLoader

from notify.interfaces import TemplateEngine


class JinjaTemplates(TemplateEngine):
    def __init__(self, folder: str) -> None:
        self._env = Environment(loader=FileSystemLoader(folder), auto_reload=True)
        self._folder = folder

    def render(self, name: str, context: dict) -> str:
        return self._env.get_template(name).render(**context)

    def exists(self, name: str) -> bool:
        return os.path.exists(os.path.join(self._folder, name))

    def reload(self) -> None:
        self._env.cache.clear()


class StringTemplates(TemplateEngine):
    def __init__(self, templates: dict[str, str]) -> None:
        self._templates = templates

    def render(self, name: str, context: dict) -> str:
        return string.Template(self._templates[name]).safe_substitute(context)

    def exists(self, name: str) -> bool:
        return name in self._templates

    def reload(self) -> None:
        pass
