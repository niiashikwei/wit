from github.Repository import Repository


class MirroredRepository(Repository):
    def mirror_url(self):
        return self.clone_url
