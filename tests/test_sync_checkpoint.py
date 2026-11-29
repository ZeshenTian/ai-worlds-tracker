from datetime import UTC, datetime
import subprocess

import httpx
import pytest

from src.apify_x import RunLedger, recover_incremental_evidence
from src.storage import read_json, write_json
from src.sync_checkpoint import Checkpoint, plan, sync_window


def test_partial_publication_retries_only_the_missing_source_and_downstream():
    attempt = {"directory": "success", "x": "failure", "titles": "success", "publish": "success"}
    assert plan(attempt) == {"directory": False, "x": True, "titles": True, "publish": True}
    assert plan(attempt | {"x": "success", "titles": "failure"}) == {
        "directory": False, "x": False, "titles": True, "publish": True,
    }
    assert plan(attempt | {"x": "success", "publish": "failure"}) == {
        "directory": False, "x": False, "titles": False, "publish": True,
    }
    assert not any(plan(dict.fromkeys(attempt, "success")).values())
    assert all(plan(dict.fromkeys(attempt, "success"), force=True).values())
    assert sync_window(datetime(2026, 11, 28, 22, 17, tzinfo=UTC)) == "2026-11-29T06:17"


def test_clean_runner_resumes_cursor_and_does_not_reissue_ambiguous_paid_request(tmp_path, monkeypatch):
    remote, runner, clean = (tmp_path / name for name in ("remote.git", "first", "clean"))
    subprocess.run(["git", "init", "--bare", str(remote)], check=True, capture_output=True)
    for root in (runner, clean):
        root.mkdir()
        monkeypatch.chdir(root)
        for args in (("init",), ("remote", "add", "origin", str(remote)),
                     ("config", "user.email", "tester@example.org"), ("config", "user.name", "Tester")):
            subprocess.run(["git", *args], check=True, capture_output=True)

    calls = []

    def provider(req):
        calls.append(req.method)
        if req.method == "POST":
            return httpx.Response(503)
        return httpx.Response(200, json={"data": {"pricingInfos": [{
            "pricingModel": "PAY_PER_EVENT",
            "pricingPerEvent": {"actorChargeEvents": {"apify-default-dataset-item": {
                "eventPriceUsd": 0.00015,
            }}},
        }]}})

    monkeypatch.chdir(runner)
    data = runner / "data"
    checkpoint = Checkpoint(data)
    checkpoint.restore()
    state = {"queries": {"key": {"upper": "123", "max_id": "99"}}}
    write_json(checkpoint.state / "cursors.json", state)
    with httpx.Client(transport=httpx.MockTransport(provider)) as client:
        ledger = RunLedger(data, client, budget="0.00015", daily=True)
        ledger.checkpoint = checkpoint
        with pytest.raises(httpx.HTTPStatusError):
            ledger.fetch("first", {"max_results": 1, "query": "example"})
        monkeypatch.chdir(clean)
        data = clean / "data"
        checkpoint = Checkpoint(data)
        checkpoint.restore()
        assert read_json(checkpoint.state / "cursors.json") == state
        ledger = RunLedger(data, client, budget="0.00015", daily=True)
        ledger.checkpoint = checkpoint
        assert "input" not in next(iter(read_json(ledger.path).values()))
        with pytest.raises(ValueError, match="Existing RESERVED attempt"):
            ledger.fetch("first", {"max_results": 1, "query": "example"})
        with pytest.raises(ValueError, match="hard budget reached"):
            ledger.fetch("next", {"max_results": 1})
    assert calls == ["GET", "POST"]


def test_recover_missing_raw_evidence_only_reads_provider(tmp_path):
    today = datetime.now(UTC).date().isoformat()
    calls = []

    def provider(req):
        calls.append((req.method, req.url.path))
        return httpx.Response(200, json=[{
            "id": "456", "username": "artist", "full_text": "I made a world",
        }])

    with httpx.Client(transport=httpx.MockTransport(provider)) as client:
        ledger = RunLedger(tmp_path, client, daily=True)
        write_json(ledger.path, {"hash": {
            "id": "charged-run", "dataset": "dataset", "period": today, "items": 1,
        }})
        recover_incremental_evidence(ledger)
        recover_incremental_evidence(ledger)
    assert (tmp_path / "raw/x/456.json").exists()
    assert calls == [("GET", "/v2/datasets/dataset/items")]
