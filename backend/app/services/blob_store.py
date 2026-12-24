"""Vercel Blob: keeps media between requests when the server's own disk is temporary.

The browser uploads to it and plays from it directly, with links signed by the frontend.
"""

import os
from pathlib import Path

from vercel.blob import sync as blob

CHUNK_BYTES = 1024 * 1024


def download(key: str, target: Path, limit: int) -> None:
    """Save an object to a file, stopping just past the limit. Raises FileNotFoundError if missing."""
    size = 0
    with blob.stream_blob(key, access="private") as source, open(target, "wb") as file:
        for chunk in source:
            file.write(chunk)
            size += len(chunk)
            if size > limit:
                break


def upload(source: Path, key: str) -> None:
    def chunks():
        with open(source, "rb") as file:
            while data := file.read(CHUNK_BYTES):
                yield data

    blob.put_blob(
        key,
        chunks(),
        access="private",
        content_length=os.path.getsize(source),
        allow_overwrite=True,
    )


def delete(keys: list[str]) -> None:
    """Deleting something that doesn't exist is fine."""
    blob.delete_blob(keys)
