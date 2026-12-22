"""Identify the backend source loaded by a running workbench."""
import hashlib
from pathlib import Path


def fingerprint():
    digest = hashlib.sha256()
    app = Path(__file__).resolve().parent
    for path in sorted(app.glob('*.py')):
        if not path.stem.isidentifier():
            continue
        digest.update(path.name.encode('utf-8'))
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()
