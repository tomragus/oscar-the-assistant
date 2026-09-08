import os
import tempfile
from pathlib import Path


def _atomic_write(path: Path, mode: str, write: callable) -> None:
    """Writes to `path` via a temp file + rename, so a reader never observes a partially-
    written file and a failure mid-write can't leave `path` truncated. `write(f)` does the
    actual writing to the open temp file handle `f`."""
    fd, tmp_path = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}-", suffix=".tmp")
    try:
        with os.fdopen(fd, mode) as f:
            write(f)
        os.replace(tmp_path, path)
    except BaseException:
        os.remove(tmp_path)
        raise


def atomic_write_text(path: Path, text: str) -> None:
    _atomic_write(path, "w", lambda f: f.write(text))


def atomic_write_bytes(path: Path, data: bytes) -> None:
    _atomic_write(path, "wb", lambda f: f.write(data))
