"""Compare the catalog visible to a browser with the checked-out release."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def verify(url: str, simulate_refresh: bool) -> None:
    root = Path(__file__).resolve().parents[1]
    worlds = [row for row in json.loads((root / "data/worlds.json").read_text())
              if row["model_era"] == "frontier" and row["review_status"] != "rejected"]
    playable = sum(bool(row["live_demo_url"]) and row["demo_health_status"] != "broken" for row in worlds)
    dated_titles = sorted((row for row in worlds if row.get("title_en")),
                          key=lambda row: row.get("first_seen_at") or "")[-20:]
    assert dated_titles, "No bilingual titles in the reference catalog"
    with sync_playwright() as driver:
        browser = driver.chromium.launch(headless=True)
        page = browser.new_page()
        page.goto(url, wait_until="domcontentloaded", timeout=90_000)
        count = lambda tab: page.locator(f'[data-tab="{tab}"] .facet-count')
        for tab, n in (("all", len(worlds)), ("playable", playable), ("video", len(worlds) - playable)):
            expect(count(tab)).to_have_text(f"{n:,}")
        search = page.locator("#wb-global-search")
        for row in dated_titles:
            search.fill(row["title_en"])
            expect(page.locator(f'article[data-id="{row["world_id"]}"] h2')).to_have_text(row["title_en"])
            visible = int(page.locator(".results strong").inner_text().split()[0].replace(",", ""))
            expect(count("all")).to_have_text(f"{visible:,}")
        search.fill("nonexistent-release-probe-72391")
        for tab in ("all", "playable", "video"):
            expect(count(tab)).to_have_text("0")
        search.fill("")
        expect(count("all")).to_have_text(f"{len(worlds):,}")
        if simulate_refresh:
            page.route("**/atlas-release.json", lambda route: route.fulfill(json={
                "format": 1, "catalogUpdatedAt": "2099-01-01T00:00:00Z",
            }))
            with page.expect_event("framenavigated", predicate=lambda f: f == page.main_frame):
                page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
            expect(count("all")).to_have_text(f"{len(worlds):,}")
        browser.close()
    print(f"{len(worlds):,} worlds, {playable} playable, {len(dated_titles)} bilingual cards and filtered counts verified.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", nargs="?", default="https://explore.worldfeed.space/")
    parser.add_argument("--simulate-refresh", action="store_true")
    args = parser.parse_args()
    verify(args.url, args.simulate_refresh)
