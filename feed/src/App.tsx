import { useState, useEffect, useRef, useCallback } from "react";
import { type FeedItem } from "./lib/types";
import { readLang, readLikes, likesKey, store } from "./lib/storage";
import { TopBar } from "./components/TopBar";
import { StageCard } from "./components/StageCard";
import { MobileFeed } from "./components/MobileFeed";

const mobileQuery = window.matchMedia("(max-width: 768px), (max-width: 959px) and (hover: none) and (pointer: coarse)");
export function App() {
  const [rows, setRows] = useState<FeedItem[]>([]),
    [i, index] = useState(0),
    [lang, setLang] = useState(readLang),
    [likes, setLikes] = useState(readLikes),
    [failed, fail] = useState(false);
  const [mobile, setMobile] = useState(mobileQuery.matches);
  useEffect(() => {
    const change = () => setMobile(mobileQuery.matches);
    mobileQuery.addEventListener("change", change);
    return () => mobileQuery.removeEventListener("change", change);
  }, []);
  const touchY = useRef<number | null>(null);
  const main = useRef<HTMLElement>(null),
    item = rows[i],
    en = lang === "en";
  useEffect(() => {
    const controller = new AbortController();
    let checking = false;
    let loaded: string | undefined;
    async function refresh() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch("/data/feed.json", { cache: "no-cache", signal: controller.signal });
        if (!response.ok) throw Error();
        const snapshot = await response.text();
        if (controller.signal.aborted || snapshot === loaded) return;
        const list: FeedItem[] = JSON.parse(snapshot);
        const clean = list.filter(
          (w) =>
            w.model_era === "frontier" &&
            ["mirror", "embed"].includes(w.tier) &&
            w.embed_url,
        );
        index(
          Math.max(
            0,
            clean.findIndex(
              (w) =>
                w.world_id === new URLSearchParams(location.search).get("w"),
            ),
          ),
        );
        setRows(clean);
        loaded = snapshot;
        fail(false);
      } catch {
        if (loaded === undefined && !controller.signal.aborted) fail(true);
      } finally {
        checking = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 300_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const move = useCallback(
    (n: number) => {
      if (rows.length) {
        index((v) => (v + n + rows.length) % rows.length);
        window.focus();
        main.current?.focus({ preventScroll: true });
      }
    },
    [rows.length],
  );
  useEffect(() => {
    if (item) history.replaceState(null, "", "/?w=" + item.world_id);
  }, [item]);
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "zh-CN";
  }, [en]);
  const toggleLike = useCallback(() => {
    if (!item) return;
    const id = item.world_id;
    const next = likes.includes(id) ? likes.filter(value => value !== id) : [...likes, id];
    setLikes(next);
    store(likesKey, JSON.stringify(next));
  }, [item, likes]);
  const handle = useCallback(
    (e: KeyboardEvent) => {
      if (!item || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (["arrowup", "k", "arrowdown", "j"].includes(k)) {
        e.preventDefault();
        e.stopPropagation();
        move(k === "arrowup" || k === "k" ? -1 : 1);
      } else if (k === "l") {
        toggleLike();
      } else if (k === "g" || k === "o") {
        const url = k === "g" ? item.external_demo_url : item.original_post_url;
        if (url) window.open(url, "_blank", "noopener,noreferrer");
      }
    },
    [item, move, toggleLike],
  );
  useEffect(() => {
    if (mobile) return;
    let last = 0;
    function wheel(e: WheelEvent) {
      if (Math.abs(e.deltaY) > 8 && Date.now() - last > 450) {
        last = Date.now();
        move(Math.sign(e.deltaY));
      }
    }
    function unlock() {
      if (!document.pointerLockElement) main.current?.focus();
    }
    window.addEventListener("keydown", handle);
    window.addEventListener("wheel", wheel, { passive: true });
    document.addEventListener("pointerlockchange", unlock);
    return () => {
      window.removeEventListener("keydown", handle);
      window.removeEventListener("wheel", wheel);
      document.removeEventListener("pointerlockchange", unlock);
    };
  }, [handle, move, mobile]);
  const toggleLanguage = () => {
    const next = en ? "zh" : "en";
    setLang(next);
    store("atlas-lang", next);
  };
  if (mobile && item) return <MobileFeed rows={rows} active={i} select={index} lang={lang}
    toggleLanguage={toggleLanguage} liked={likes.includes(item.world_id)} toggleLike={toggleLike} />;
  return (
    <main
      ref={main}
      tabIndex={-1}
      onTouchStart={(e) => {
        touchY.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchY.current;
        touchY.current = null;
        if (start !== null) {
          const delta = start - e.changedTouches[0].clientY;
          if (Math.abs(delta) > 55) move(Math.sign(delta));
        }
      }}
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest("iframe,input"))
          main.current?.focus({ preventScroll: true });
      }}
    >
      <TopBar
        lang={lang}
        item={item}
        position={i + 1}
        total={rows.length}
        move={move}
        liked={!!item && likes.includes(item.world_id)}
        toggleLike={toggleLike}
        reset={() => {
          index(0);
          main.current?.focus();
        }}
        toggle={toggleLanguage}
      />
      {item ? (
        <>
          <StageCard
            key={item.world_id}
            item={item}
            lang={lang}
            bridge={(e) => {
              if (e.key.startsWith("Arrow")) handle(e);
            }}
          />
        </>
      ) : (
        <p>
          {failed
            ? en
              ? "Feed unavailable"
              : "加载失败"
            : en
              ? "Loading…"
              : "加载中…"}
        </p>
      )}
    </main>
  );
}
