"""Raise a daily issue when the morning slot misses its public-release deadline."""

from datetime import UTC, datetime, time
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from .sync_checkpoint import Checkpoint, SHANGHAI, STAGES, plan


def assess(windows, now):
    local = now.astimezone(SHANGHAI)
    day = local.date()
    deadline = datetime.combine(day, time(8), SHANGHAI)
    record = windows.get(f"{day}T06:17", {})
    if local < deadline:
        return day, "before-deadline", record
    if not record:
        return day, "missing", record
    finished = record.get("completed_at")
    if not finished and not any(plan(record).values()):
        finished = record.get("published_at")
    if not finished:
        return day, "incomplete", record
    published = datetime.fromisoformat(finished)
    return day, "on-time" if published <= deadline else "late", record


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True).strip()


def ensure_issue(repo, day, status, record):
    title = f"WorldFeed morning sync missed {day}"
    pages = json.loads(gh("api", "--method", "GET", "--paginate", "--slurp",
                          f"repos/{repo}/issues", "-f", "state=all",
                          "-f", f"since={day}T00:00:00+08:00", "-f", "per_page=100"))
    for page in pages:
        for issue in page:
            if issue["title"] == title and "pull_request" not in issue:
                return issue["html_url"]
    stages = "".join(f"- {stage}: {record.get(stage, 'pending')}\n" for stage in STAGES)
    body = (
        f"The {day} morning update missed its 08:00 Asia/Shanghai deadline. "
        f"The latest check marked it **{status}**.\n\n"
        f"{stages}\n"
        f"Last public verification: {record.get('published_at', 'pending')}\n\n"
        f"[Morning and retry runs](https://github.com/{repo}/actions/workflows/sync-worlds.yml)\n"
    )
    with TemporaryDirectory() as directory:
        path = Path(directory) / "issue.md"
        path.write_text(body, encoding="utf-8")
        return gh("issue", "create", "--repo", repo, "--title", title, "--body-file", str(path))


def main():
    checkpoint = Checkpoint(Path("data"))
    checkpoint.restore()
    day, status, record = assess(checkpoint.windows(), datetime.now(UTC))
    print(f"{day} morning update: {status}")
    if status in {"missing", "incomplete", "late"}:
        issue = ensure_issue(os.environ["GITHUB_REPOSITORY"], str(day), status, record)
        raise SystemExit(f"Morning report: {issue}")


if __name__ == "__main__":
    main()
