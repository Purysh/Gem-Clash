import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from bot.main import build_dispatcher, play_keyboard, webapp_url  # noqa: E402


def test_dispatcher_builds_and_payload_sanitised(monkeypatch):
    monkeypatch.setenv("WEBAPP_URL", "https://game.example")
    assert build_dispatcher() is not None
    assert webapp_url("ref_123") == "https://game.example?startapp=ref_123"
    assert webapp_url("bad payload<script>") == "https://game.example"
    kb = play_keyboard("x")
    assert kb.inline_keyboard[0][0].web_app.url.endswith("startapp=x")
