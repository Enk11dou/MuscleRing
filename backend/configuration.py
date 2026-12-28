"""Server-only dotenv persistence. Never return stored credentials to the browser."""
import json
import os
import re
import tempfile
from pathlib import Path


def persist_config(path: Path, key: str, model: str) -> None:
    # Preserve unrelated user settings and comments; atomic replacement keeps failure recoverable.
    existing = path.read_text() if path.exists() else "# MuscleRing server-only configuration. Never distribute this file.\n"
    lines = [line for line in existing.splitlines()
             if not re.match(r"^\s*(?:export\s+)?DEEPSEEK_(?:API_KEY|MODEL)\s*=", line)]
    text = "\n".join(lines) + "\nDEEPSEEK_API_KEY=" + json.dumps(key) + "\nDEEPSEEK_MODEL=" + json.dumps(model) + "\n"
    fd, temporary = tempfile.mkstemp(prefix=".musclering-config-", dir=path.parent)
    try:
        with os.fdopen(fd, "w") as output:
            os.fchmod(output.fileno(), 0o600)
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
