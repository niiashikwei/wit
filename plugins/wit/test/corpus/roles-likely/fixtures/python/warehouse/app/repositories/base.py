class RepositoryError(Exception):
    """Raised when a repository can't reach its store."""

    def __init__(self, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable
