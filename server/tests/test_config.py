"""Settings parsing and environment precedence."""

from __future__ import annotations

import pytest

from aura import config
from aura.config import load_env_files, parse_env_file, settings_from_env

ENV_NAMES = [
    "SUPABASE_URL", "VITE_SUPABASE_URL", "SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "GEMINI_MODEL",
    "AURA_CORS_ORIGINS", "AURA_CATALOG_DIR", "AURA_STATIC_DIR", "AURA_RUN_JOBS",
    "AURA_THEME_SECONDS", "AURA_TIDY_THRESHOLD", "AURA_THEMES_PER_WEEK", "AURA_JOB_SECRET",
    "FOO", "BAR",
]


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


def test_parse_skips_comments_and_blanks():
    assert parse_env_file("# note\n\nFOO=1\nnot a pair\n") == {"FOO": "1"}


def test_parse_export_prefix():
    assert parse_env_file("export FOO=bar") == {"FOO": "bar"}


def test_parse_quotes_are_stripped():
    text = "FOO=\"a b\"\nBAR='c # not a comment'"
    assert parse_env_file(text) == {"FOO": "a b", "BAR": "c # not a comment"}


def test_parse_inline_comment_only_after_space():
    assert parse_env_file("FOO=abc # hello\nBAR=a#b") == {"FOO": "abc", "BAR": "a#b"}


def test_parse_value_may_contain_equals():
    assert parse_env_file("FOO=a=b=c") == {"FOO": "a=b=c"}


def test_real_env_wins_over_files(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text("FOO=file\nBAR=file")
    monkeypatch.setenv("FOO", "real")
    load_env_files(tmp_path)
    assert config.os.environ["FOO"] == "real"
    assert config.os.environ["BAR"] == "file"
    monkeypatch.delenv("BAR")


def test_env_local_overrides_env(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text("FOO=base")
    (tmp_path / ".env.local").write_text("FOO=local")
    load_env_files(tmp_path)
    assert config.os.environ["FOO"] == "local"
    monkeypatch.delenv("FOO")


def test_missing_files_are_fine(tmp_path):
    load_env_files(tmp_path)


def test_settings_fall_back_to_vite_names(monkeypatch):
    monkeypatch.setenv("VITE_SUPABASE_URL", "https://x.supabase.co/")
    monkeypatch.setenv("VITE_SUPABASE_ANON_KEY", "anon")
    settings = settings_from_env()
    assert settings.supabase_url == "https://x.supabase.co"  # trailing slash trimmed
    assert settings.anon_key == "anon"
    assert settings.configured
    assert not settings.has_service_role and not settings.has_gemini


def test_server_names_beat_vite_names(monkeypatch):
    monkeypatch.setenv("VITE_SUPABASE_URL", "https://vite")
    monkeypatch.setenv("SUPABASE_URL", "https://server")
    assert settings_from_env().supabase_url == "https://server"


def test_google_api_key_is_a_gemini_fallback(monkeypatch):
    monkeypatch.setenv("GOOGLE_API_KEY", "gk")
    assert settings_from_env().gemini_api_key == "gk"


def test_defaults_and_clamps(monkeypatch):
    settings = settings_from_env()
    assert not settings.configured
    assert settings.run_jobs is True
    assert settings.gemini_model == "gemini-flash-latest"
    monkeypatch.setenv("AURA_THEME_SECONDS", "5")
    monkeypatch.setenv("AURA_THEMES_PER_WEEK", "-3")
    monkeypatch.setenv("AURA_RUN_JOBS", "no")
    monkeypatch.setenv("AURA_CORS_ORIGINS", "http://a, http://b ,")
    settings = settings_from_env()
    assert settings.theme_every_seconds == 60.0  # never faster than a minute
    assert settings.themes_per_week == 0
    assert settings.run_jobs is False
    assert settings.cors_origins == ("http://a", "http://b")


def test_bad_number_uses_default(monkeypatch):
    monkeypatch.setenv("AURA_TIDY_THRESHOLD", "high")
    assert settings_from_env().tidy_match_threshold == 0.80
