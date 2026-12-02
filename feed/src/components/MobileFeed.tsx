import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, Code, Heart, Library } from "lucide-react";
import { titleOf, type FeedItem, type Language } from "../lib/types";
import { StageCard } from "./StageCard";
import { atlas } from "./TopBar";

interface Props {
  rows: FeedItem[];
  active: number;
  select: (index: number) => void;
  lang: Language;
  toggleLanguage: () => void;
  liked: boolean;
  toggleLike: () => void;
}

export function MobileFeed({ rows, active, select, lang, toggleLanguage, liked, toggleLike }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [playingId, play] = useState<string | null>(null);
  const world = rows[active];
  const playing = world.world_id === playingId;
  const en = lang === "en";
  function jump(index: number) {
    play(null);
    const next = (index + rows.length) % rows.length;
    scroller.current?.children[next].scrollIntoView({ behavior: "instant", block: "start" });
    select(next);
  }

  const current = useRef(active);
  useLayoutEffect(() => { current.current = active; }, [active]);
  useLayoutEffect(() => {
    const root = scroller.current!;
    root.children[current.current].scrollIntoView({ behavior: "instant" });
    function snapped(element: Element | null) {
      if (element instanceof HTMLElement && element.parentElement === root) {
        if (Math.abs(element.getBoundingClientRect().top - root.getBoundingClientRect().top) < root.clientHeight * 0.4) {
          select(Number(element.dataset.index));
        }
      }
    }
    if ("onscrollsnapchange" in HTMLElement.prototype) {
      const change = (event: Event) => snapped((event as Event & { snapTargetBlock: Element | null }).snapTargetBlock);
      root.addEventListener("scrollsnapchange", change);
      return () => root.removeEventListener("scrollsnapchange", change);
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.intersectionRatio >= 0.6) snapped(entry.target);
    }, { root, threshold: [0.6] });
    Array.from(root.children).forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [rows, select]);

  const original = world.external_demo_url || world.embed_url!;
  return <main className="mobile-feed">
    <div className="snap-feed" ref={scroller} data-playing={playing}>
      {rows.map((item, i) => <section key={item.world_id} className="slide" data-index={i}
        data-world={item.world_id} aria-current={i === active ? "location" : undefined} inert={i !== active}>
        {Math.abs(i - active) <= 2 && (playing && i === active
          ? <StageCard item={world} lang={lang} bridge={() => {}} />
          : <>
            {item.thumbnail_url && <div className="wash" style={{backgroundImage: 'url("' + item.thumbnail_url + '")'}} />}
            {item.preview_video_url && i === active
              ? <video className="cover" src={item.preview_video_url} poster={item.thumbnail_url ?? undefined} autoPlay playsInline muted loop />
              : item.thumbnail_url ? <img className="cover" src={item.thumbnail_url} alt="" /> :
              <div className="poster"><strong>{titleOf(item, lang)}</strong><div>{(en ? item.tech_stack_en : item.tech_stack).map(tag => <small key={tag}>{tag}</small>)}</div></div>}
            <div className="slide-info">
              <h1>{titleOf(item, lang)}</h1>
              <div className="byline">{en ? item.author_en : item.author} {item.primary_model && <span className="model" data-family={item.model_family}>{item.primary_model}</span>}</div>
              <p>{en ? item.summary_en : item.summary_zh}</p>
              <button className="play-live" onClick={() => play(item.world_id)}>▶ {en ? "Play Live" : "进入试玩"}</button>
            </div>
            <aside className="thumb-rail">
              <button data-action="like" aria-label={en ? "Like" : "点赞"} aria-pressed={i === active && liked} onClick={toggleLike}><Heart/><small>{item.x_likes + Number(i === active && liked)}</small></button>
              <a href={item.external_demo_url || item.embed_url!} target="_blank" rel="noreferrer" data-action="official" aria-label={en ? "Original link" : "原始链接"}><ArrowUpRight/></a>
              {item.repo_url && <a href={item.repo_url} target="_blank" rel="noreferrer" data-action="repo" aria-label={en ? "Code" : "代码"}><Code/></a>}
              <button data-action="prev" aria-label={en ? "Previous" : "上一个"} onClick={() => jump(i - 1)}><ArrowUp/></button>
              <button data-action="next" aria-label={en ? "Next" : "下一个"} onClick={() => jump(i + 1)}><ArrowDown/></button>
            </aside>
          </>)}
      </section>)}
    </div>
    <header className="feed-head">{playing ? <>
      <button data-action="back" onClick={() => play(null)}>← {en ? "Back" : "返回继续刷"}</button>
      <strong>{titleOf(world, lang)}</strong>
      <button onClick={() => jump(active + 1)}>{en ? "Next" : "下一个"} ↓</button>
      <a href={original} target="_blank" rel="noreferrer" aria-label={en ? "Original link" : "原始链接"}><ArrowUpRight/></a>
    </> : <>
      <button className="brand" onClick={() => jump(0)}>WorldFeed</button>
      <span className="position">{active + 1} / {rows.length}</span>
      <button onClick={toggleLanguage}>{en ? "中文" : "EN"}</button>
      <a href={atlas} aria-label={en ? "Explore" : "探索世界"}><Library/></a>
    </>}</header>
  </main>;
}
