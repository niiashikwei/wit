from pulpcore.plugin.models import Content, Remote, Repository


class Package(Content):
    TYPE = "package"


class NpmRemote(Remote):
    TYPE = "npm"


class NpmRepository(Repository):
    TYPE = "npm"
    CONTENT_TYPES = [Package]
