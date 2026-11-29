"""Persist the small sync journal independently of the Actions cache."""

import argparse
from datetime import UTC, datetime, timedelta
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

from .storage import read_json, write_json


REF = "refs/heads/sync-checkpoint"
FILES = ("ledger.json", "cursors.json", "windows.json", "catalog_seeds.json")
STAGES = ("directory", "x", "titles", "publish")
SHANGHAI = ZoneInfo("Asia/Shanghai")


def sync_window(now):
    local = now.astimezone(SHANGHAI)
    clock = local.strftime("%H:%M")
    if clock < "06:17":
        return f"{local.date() - timedelta(days=1)}T19:23"
    return f"{local.date()}T{'06:17' if clock < '19:23' else '19:23'}"


def plan(completed, force=False):
    directory = force or completed.get("directory") != "success"
    x = force or completed.get("x") != "success"
    titles = directory or x or completed.get("titles") != "success"
    publish = titles or completed.get("publish") != "success"
    return dict(zip(STAGES, (directory, x, titles, publish)))


def git(*args, env=None):
    return subprocess.run(
        ("git", *args), check=True, stdout=subprocess.PIPE, env=env,
    ).stdout


class Checkpoint:
    def __init__(self, root):
        self.state = root / "state/apify_x"
        self.head = self.state / ".checkpoint-head"
        self.seeds = root / "state/catalog_seeds.json"

    def path(self, name):
        return self.seeds if name == "catalog_seeds.json" else self.state / name

    def restore(self):
        self.state.mkdir(parents=True, exist_ok=True)
        head = ""
        if git("ls-remote", "origin", REF).strip():
            git("fetch", "--no-tags", "--depth=1", "origin", REF)
            head = git("rev-parse", "FETCH_HEAD").decode().strip()
            for name in FILES:
                if git("ls-tree", head, "--", name):
                    self.path(name).write_bytes(git("show", f"{head}:{name}"))
                elif name != "catalog_seeds.json":
                    self.path(name).unlink(missing_ok=True)
        self.head.write_text(head)

    def save(self):
        parent = self.head.read_text()
        with TemporaryDirectory() as directory:
            env = os.environ | {"GIT_INDEX_FILE": str(Path(directory) / "index")}
            git("read-tree", "--empty", env=env)
            for name in FILES:
                path = self.path(name)
                if not path.exists():
                    continue
                if name == "ledger.json":
                    # Request hashes, caps and provider IDs are sufficient for
                    # recovery. Keep request bodies and error details off Git.
                    fields = {"period", "id", "dataset", "maximum_usd", "status",
                              "usage_usd", "items", "incomplete", "refused_at", "fetched_at"}
                    rows = {key: {k: v for k, v in entry.items() if k in fields}
                            for key, entry in read_json(path).items() if entry.get("period")}
                    path = Path(directory) / name
                    write_json(path, rows)
                elif name == "cursors.json":
                    rows = read_json(path)
                    for cursor in rows.get("queries", {}).values():
                        cursor.pop("error", None)
                    path = Path(directory) / name
                    write_json(path, rows)
                blob = git("hash-object", "-w", str(path)).decode().strip()
                git("update-index", "--add", "--cacheinfo", f"100644,{blob},{name}", env=env)
            tree = git("write-tree", env=env).decode().strip()
        if parent and tree == git("rev-parse", f"{parent}^{{tree}}").decode().strip():
            return
        parents = ("-p", parent) if parent else ()
        commit = git("commit-tree", tree, *parents, "-m", "Checkpoint catalog sync").decode().strip()
        git("push", "origin", f"{commit}:{REF}")
        self.head.write_text(commit)

    def windows(self):
        path = self.state / "windows.json"
        return read_json(path) if path.exists() else {}

    def mark(self, window, stage, status):
        windows = self.windows()
        completed = windows.setdefault(window, {})
        completed[stage] = status
        if stage in {"directory", "x"}:
            completed.pop("titles", None)
        if stage != "publish":
            completed.pop("publish", None)
        elif status == "success":
            completed["published_revision"] = git("rev-parse", "HEAD").decode().strip()
            completed["published_at"] = datetime.now(UTC).isoformat()
            if not any(plan(completed).values()):
                completed.setdefault("completed_at", completed["published_at"])
        if stage == "titles" and status == "success":
            completed["titles_completed_at"] = datetime.now(UTC).isoformat()
        write_json(self.state / "windows.json", dict(sorted(windows.items())[-16:]))
        self.save()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("restore")
    planner = sub.add_parser("plan")
    planner.add_argument("--clock", required=True)
    planner.add_argument("--force", action="store_true")
    mark = sub.add_parser("mark")
    mark.add_argument("window")
    mark.add_argument("stage", choices=STAGES)
    mark.add_argument("status", choices=("pending", "success", "failure", "skipped", "cancelled"))
    report = sub.add_parser("report")
    report.add_argument("window")
    args = parser.parse_args()
    checkpoint = Checkpoint(Path("data"))
    if args.command == "mark":
        checkpoint.mark(args.window, args.stage, args.status)
    elif args.command == "restore":
        checkpoint.restore()
    elif args.command == "report":
        completed = checkpoint.windows().get(args.window, {})
        for stage in STAGES:
            print(f"- {stage}: {completed.get(stage, 'pending')}")
        if any(plan(completed).values()):
            raise SystemExit(1)
    else:
        window = sync_window(datetime.fromisoformat(args.clock))
        windows = checkpoint.windows()
        decisions = plan(windows.get(window, {}), args.force)
        previous = next((item["published_revision"] for _, item in sorted(windows.items(), reverse=True)
                         if item.get("published_revision")), "")
        with Path(os.environ["GITHUB_OUTPUT"]).open("a") as out:
            print(f"window={window}", file=out)
            print(f"previous={previous}", file=out)
            for stage, needed in decisions.items():
                print(f"{stage}={str(needed).lower()}", file=out)


if __name__ == "__main__":
    main()
