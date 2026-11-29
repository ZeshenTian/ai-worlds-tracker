from datetime import datetime


def test_morning_alert_when_evening_succeeded_but_no_morning_run():
    from src.sync_watch import assess

    old = {"2026-11-28T19:23": {"published_at": "2026-11-28T19:50:00+08:00",
                                 "directory": "success", "x": "success",
                                 "titles": "success", "publish": "success"}}
    assert assess(old, datetime.fromisoformat("2026-11-29T07:59:59+08:00"))[1] == "before-deadline"
    assert assess(old, datetime.fromisoformat("2026-11-29T08:00:00+08:00"))[1] == "missing"


def test_morning_alert_requires_every_stage_and_uses_actual_completion_time():
    from src.sync_watch import assess

    window = "2026-11-29T06:17"
    now = datetime.fromisoformat("2026-11-29T08:33:00+08:00")
    record = {"directory": "success", "x": "failure", "titles": "success",
              "publish": "success", "published_at": "2026-11-29T07:55:00+08:00"}
    assert assess({window: record}, now)[1] == "incomplete"
    assert assess({window: record | {"x": "success"}}, now)[1] == "on-time"
    assert assess({window: record | {"x": "success", "published_at": "2026-11-29T08:01:00+08:00"}}, now)[1] == "late"
    assert assess({window: record | {"completed_at": "2026-11-29T07:55:00+08:00"}}, now)[1] == "on-time"


def test_backup_watch_uses_existing_alert(monkeypatch):
    from src import sync_watch

    calls = []

    def gh(*args):
        calls.append(args)
        return '[[{"title":"WorldFeed morning sync missed 2026-11-29","html_url":"https://example.org/issue"}]]'

    monkeypatch.setattr(sync_watch, "gh", gh)
    assert sync_watch.ensure_issue("owner/repo", "2026-11-29", "missing", {}) == "https://example.org/issue"
    assert len(calls) == 1
