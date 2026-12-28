"""Keep default local diagnostics from writing into a developer's runtime DB."""
from pathlib import Path
import pytest
from backend.ai_debug import DebugStore
import backend.app as app_module

@pytest.fixture(autouse=True)
def isolate_default_debug_store(tmp_path,monkeypatch):
    runtime=Path(app_module.__file__).resolve().parents[1]/'.local'/'ai-debug.sqlite3'
    def isolated(path):return DebugStore(tmp_path/'runtime-debug.sqlite3' if path==runtime else path)
    monkeypatch.setattr(app_module,'DebugStore',isolated)
