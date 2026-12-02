"use client";
/* eslint-disable @next/next/no-html-link-for-pages */
import type { ReactNode } from "react";
import { copy, useLang } from "@/lib/i18n";
import { feedBase } from "@/lib/worlds";
import { CommandSearch } from "./command-search";
import meta from "@/data/meta.json";
import { useEffect, useSyncExternalStore } from "react";
const subscribe = () => () => {};
export function useFeedBase() {
  return useSyncExternalStore(
    subscribe,
    feedBase,
    () =>
      process.env.NEXT_PUBLIC_WORLDFEED_URL ||
      "https://worldfeed.space",
  );
}
export function Shell({
  children,
  isHome = false,
}: {
  children: ReactNode;
  active: "catalog";
  isHome?: boolean;
  hideFooter?: boolean;
}) {
  const [lang, toggle] = useLang(),
    t = copy[lang],
    base = useFeedBase();
  useEffect(() => {
    const controller = new AbortController();
    let checking = false;
    const loadedVersion = document.querySelector<HTMLMetaElement>('meta[name="atlas-release"]')?.content;
    async function checkRelease() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch("/atlas-release.json", {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const release = await response.json();
        if (typeof release !== "object" || release === null ||
          !("format" in release) || release.format !== 1 ||
          !("catalogUpdatedAt" in release) || typeof release.catalogUpdatedAt !== "string") return;
        const version = "version" in release && typeof release.version === "string" ? release.version : "";
        const current = Date.parse(meta.last_updated_at);
        const incoming = Date.parse(release.catalogUpdatedAt);
        const versionChanged = /^[a-f0-9]{64}$/.test(version)
          && loadedVersion && version !== loadedVersion;
        if (incoming > current || (incoming === current && versionChanged)) {
          const target = version || release.catalogUpdatedAt;
          const [lastTarget, lastTime] = (sessionStorage.getItem("atlas:refresh-version") ?? "").split("|");
          if (lastTarget === target && Date.now() - Number(lastTime) < 15_000) return;
          sessionStorage.setItem("atlas:refresh-version", target + "|" + Date.now());
          location.reload();
        }
      } catch {
        // An offline tab keeps its current catalog.
      } finally {
        checking = false;
      }
    }
    const timer = window.setInterval(checkRelease, 300_000);
    document.addEventListener("visibilitychange", checkRelease);
    window.addEventListener("pageshow", checkRelease);
    window.addEventListener("focus", checkRelease);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkRelease);
      window.removeEventListener("pageshow", checkRelease);
      window.removeEventListener("focus", checkRelease);
    };
  }, []);
  return (
    <>
      <header>
        <span className="wordmark">{t.brand}</span>
        <CommandSearch isHome={isHome} />
        <nav>
          <a href={base}>{lang === "en" ? "WorldFeed ↗" : "刷世界 ↗"}</a>
          <button onClick={toggle}>{t.langSwitchLabel}</button>
        </nav>
      </header>
      <main>{children}</main>
      <footer>
        {t.brand} · © {meta.last_updated_at.slice(0, 4)} ·{" "}
        {meta.last_updated_at.slice(0, 10)}
      </footer>
    </>
  );
}
