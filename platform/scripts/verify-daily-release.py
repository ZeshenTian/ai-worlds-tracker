"""Compare the catalog visible to a browser with the checked-out release."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import time
from urllib.parse import quote, urljoin
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def verify_refresh(atlas_url=None, feed_url=None):
    failures = []
    with sync_playwright() as driver:
        browser = driver.chromium.launch(headless=True)
        if atlas_url:
            page = browser.new_page()
            page.goto(atlas_url, wait_until="load")
            timestamp = json.loads((ROOT / "platform/data/meta.json").read_text())["last_updated_at"]
            page.route("**/atlas-release.json", lambda route: route.fulfill(json={
                "format": 1, "catalogUpdatedAt": timestamp, "version": "a" * 64,
            }))
            try:
                with page.expect_event("framenavigated", predicate=lambda f: f == page.main_frame, timeout=5000):
                    page.evaluate("window.dispatchEvent(new Event('focus'))")
                expect(page.locator('[data-tab="all"] .facet-count')).to_be_visible()
                print("Atlas refreshes for a new content version with the same timestamp.")
            except Exception as error:
                failures.append(f"Atlas did not refresh: {str(error).splitlines()[0]}")
        if feed_url:
            page = browser.new_page()
            rows = json.loads((ROOT / "feed/dist/data/feed.json").read_text())
            item = next(row for row in rows if row.get("tier") == "mirror")
            identifier = item["world_id"]
            page.goto(feed_url + "?w=" + quote(identifier), wait_until="domcontentloaded")
            frame = page.locator("iframe[data-world-embed]")
            expect(frame).to_have_attribute("title", item["title_en"])
            page.route("**/data/feed.json", lambda route: route.fulfill(json=[
                row | {"title_en": "Same world, refreshed title"} if row["world_id"] == identifier else row
                for row in rows
            ]))
            page.evaluate("window.dispatchEvent(new Event('focus'))")
            try:
                expect(frame).to_have_attribute("title", "Same world, refreshed title", timeout=5000)
                expect(page.locator(".stage")).to_have_attribute("data-world", identifier)
                print("WorldFeed refreshes the data while preserving the active world.")
            except AssertionError as error:
                failures.append(f"WorldFeed did not refresh: {str(error).splitlines()[0]}")
        browser.close()
    if failures:
        raise AssertionError("\n".join(failures))


def catalog_titles(worlds, overrides):
    result = {}
    for row in worlds:
        identifier = row["world_id"]
        title = next((value for value in (overrides.get(identifier, {}).get("title"), row.get("title_en"), row.get("title"))
                      if value and not re.search(r"[\u3400-\u9fff\u3040-\u30ff]", value)), None)
        if title:
            result[identifier] = title
    return result


def get(url, path):
    request = Request(urljoin(url, path), headers={
        "Cache-Control": "no-cache",
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36",
    })
    with urlopen(request, timeout=20) as response:
        assert response.geturl().startswith(url), f"{path} redirected off the public domain"
        return response.read()


def assert_release(url, path, version, revision):
    actual = json.loads(get(url, path))
    assert actual.get("format") == 1, f"{path}: unexpected format"
    assert actual.get("sourceRevision") == revision, f"{path}: release {actual.get('sourceRevision')}, expected {revision}"
    assert actual.get("version") == version, f"{path}: fingerprint disagrees with the expected snapshot"


def verify(url, feed_url=None, previous=None, wait=0, revision=None):
    data = ROOT / "platform/data"
    worlds_file = data / "worlds.json"
    worlds = [row for row in json.loads(worlds_file.read_bytes())
              if row["model_era"] == "frontier" and row["review_status"] != "rejected"]
    playable = sum(bool(row["live_demo_url"]) and row["demo_health_status"] != "broken" for row in worlds)
    titles = catalog_titles(worlds, json.loads((data / "worlds-en.json").read_bytes()))
    previous_titles = {}
    if previous:
        def read_previous(name):
            return json.loads(subprocess.check_output(["git", "-C", str(ROOT), "show", f"{previous}:platform/data/{name}.json"]))
        previous_titles = catalog_titles(read_previous("worlds"), read_previous("worlds-en"))
    dated = sorted((row for row in worlds if row["world_id"] in titles),
                   key=lambda row: row.get("first_seen_at") or "", reverse=True)
    changed = [row for row in dated if titles[row["world_id"]] != previous_titles.get(row["world_id"])]
    to_check = changed if previous and changed else dated[:20]
    assert to_check, "No English titles in the reference catalog"
    feed_count = 0
    if revision:
        atlas_version = sha256(b"".join((data / f"{name}.json").read_bytes() + b"\0"
                                     for name in ("worlds", "worlds-en", "embeddable-ids", "meta"))).hexdigest()
        expected_feed = (ROOT / "feed/dist/data/feed.json")
        if not expected_feed.exists():
            expected_feed = ROOT / "feed/public/data/feed.json"
        feed_version = sha256(expected_feed.read_bytes()).hexdigest() if feed_url else None
        deadline = time.monotonic() + wait
        while True:
            try:
                assert_release(url, "atlas-release.json", atlas_version, revision)
                html = get(url, "")
                assert f'name="sourceRevision" content="{revision}"'.encode() in html, "Catalog HTML still serves an older release"
                assert f'name="atlas-release" content="{atlas_version}"'.encode() in html, "Catalog HTML fingerprint differs"
                if feed_url:
                    assert_release(feed_url, "feed-release.json", feed_version, revision)
                    html = get(feed_url, "")
                    assert f'name="sourceRevision" content="{revision}"'.encode() in html, "Feed HTML still serves an older release"
                    feed_data = get(feed_url, "data/feed.json")
                    assert sha256(feed_data).hexdigest() == feed_version, "Feed data still serves an older release"
                    feed_rows = json.loads(feed_data)
                break
            except (ValueError, OSError, AssertionError) as error:
                if time.monotonic() >= deadline:
                    raise
                print(f"Waiting for release {revision[:12]} ({error})", flush=True)
                time.sleep(min(15, max(0, deadline - time.monotonic())))
    if feed_url:
        if not revision:
            feed_rows = json.loads(get(feed_url, "data/feed.json"))
        feed_ids = [row["world_id"] for row in feed_rows if row["model_era"] == "frontier"
                    and row["tier"] in {"mirror", "embed"} and row["embed_url"]]
        expected_ids = set(json.loads((data / "embeddable-ids.json").read_bytes()))
        assert len(feed_ids) == len(expected_ids) and set(feed_ids) == expected_ids, "Feed and catalog playable IDs differ"
        feed_count = len(feed_ids)
    with sync_playwright() as driver:
        browser = driver.chromium.launch(headless=True)
        page = browser.new_page()
        page.goto(url, wait_until="domcontentloaded", timeout=90_000)
        if revision:
            expect(page.locator('meta[name="sourceRevision"]')).to_have_attribute("content", revision)
        count = lambda tab: page.locator(f'[data-tab="{tab}"] .facet-count')
        for tab, n in (("all", len(worlds)), ("playable", playable), ("video", len(worlds) - playable)):
            expect(count(tab)).to_have_text(f"{n:,}")
        search = page.locator("#wb-global-search")
        for row in to_check:
            identifier = row["world_id"]
            title = titles[identifier]
            search.fill(title)
            heading = page.locator(f'article[data-id="{identifier}"] h2')
            # Common titles can occur on later pages of the same search.
            pagination = page.locator(".pagination button").last
            while heading.count() == 0 and pagination.is_visible() and pagination.is_enabled():
                pagination.click()
            expect(heading).to_have_text(title)
            visible = int(page.locator(".results strong").inner_text().split()[0].replace(",", ""))
            expect(count("all")).to_have_text(f"{visible:,}")
        search.fill("nonexistent-release-probe-72391")
        for tab in ("all", "playable", "video"):
            expect(count(tab)).to_have_text("0")
        search.fill("")
        expect(count("all")).to_have_text(f"{len(worlds):,}")
        if feed_url:
            item = next(row for row in feed_rows if row["world_id"] in expected_ids)
            page.goto(urljoin(feed_url, "?w=" + quote(item["world_id"])), wait_until="domcontentloaded")
            expect(page.locator(".stage")).to_have_attribute("data-world", item["world_id"])
            expect(page.locator(".switcher span")).to_have_text(re.compile(rf" / {feed_count}$"))
        browser.close()
    print(f"{len(worlds):,} worlds, {playable} playable links, {len(to_check)} English titles, {feed_count} direct-play IDs verified.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", nargs="?", default="https://explore.worldfeed.space/")
    parser.add_argument("--simulate-refresh", action="store_true")
    parser.add_argument("--feed-url")
    parser.add_argument("--refresh-only", action="store_true")
    parser.add_argument("--revision")
    parser.add_argument("--previous")
    parser.add_argument("--wait", type=int, default=0)
    args = parser.parse_args()
    if not args.refresh_only:
        verify(args.url, args.feed_url, args.previous, args.wait, args.revision)
    if args.simulate_refresh or args.refresh_only:
        verify_refresh(args.url, args.feed_url)
