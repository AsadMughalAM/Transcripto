class AppError(Exception):
    """An error whose message is safe to show to the user."""

    status_code = 400
    code = "bad_request"

    def __init__(self, message: str, *, code: str | None = None, status_code: int | None = None):
        super().__init__(message)
        self.message = message
        self.code = code or self.code
        self.status_code = status_code or self.status_code


class MediaError(AppError):
    """The file itself is the problem, so retrying cannot help."""

    status_code = 422
    code = "invalid_media"


class JobCancelled(Exception):
    """The job was deleted while the worker was processing it."""
