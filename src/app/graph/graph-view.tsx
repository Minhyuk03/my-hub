"use client";

import { ChevronDown, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type ForceGraphType from "force-graph";
import type { GraphLink, GraphNode } from "@/server/graph";

type FGNode = GraphNode & { x?: number; y?: number };
type FGLink = Omit<GraphLink, "source" | "target"> & { source: string | FGNode; target: string | FGNode };
type Data = { nodes: FGNode[]; links: FGLink[]; stats: { notes: number; links: number; tags: number; suggested: number } };

export type GraphOptionsState = {
  tags: boolean;
  files: boolean;
  orphans: boolean;
  /** 태그 있는 모든 파일 */
  all: boolean;
  /** AI 제안 태그 (점선) */
  suggested: boolean;
  color: "folder" | "tag" | "source";
  project: string;
};

// 밝은 화면·어두운 화면 모두에서 구분되는 색
const PALETTE = ["#22c55e", "#3b82f6", "#f59e0b", "#ec4899", "#a855f7", "#14b8a6", "#ef4444", "#84cc16", "#06b6d4", "#f97316"];
/** "#22c55e" → "34,197,94" */
const hexToRgb = (hex: string) => {
  const h = hex.replace("#", "");
  const v = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return `${(v >> 16) & 255},${(v >> 8) & 255},${v & 255}`;
};
/** 강조 색: 이어진 선(옅은 파랑), 마우스를 올린 점(푸른 회색) */
const HL_LINK = "125,160,215";
const HL_NODE = "#7f93b2";
/** 두 색 섞기 (t=0 이면 a, 1 이면 b) */
const mix = (a: string, b: string, t: number) => {
  const [r1, g1, b1] = hexToRgb(a).split(",").map(Number);
  const [r2, g2, b2] = hexToRgb(b).split(",").map(Number);
  const m = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgb(${m(r1, r2)},${m(g1, g2)},${m(b1, b2)})`;
};
/** 강조가 나타나고 사라지는 시간(ms) */
const FADE_MS = 450;
/** 이름이 보이기 시작하는 확대 배율 / 다 보이는 배율 */
const LABEL_FROM = 1.8;
const LABEL_FULL = 2.6;
const idOf = (x: string | FGNode) => (typeof x === "string" ? x : x.id);

export function GraphView({ opts, reloadKey }: { opts: GraphOptionsState; reloadKey: number }) {
  const box = useRef<HTMLDivElement>(null);
  const fg = useRef<ForceGraphType<FGNode, FGLink> | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [q, setQ] = useState("");
  // 정보창(개수·색 범례) 접기: 기억한 값 → 없으면 좁은 화면(휴대폰)은 접어서 시작
  const [infoOpen, setInfoOpen] = useState(true);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("hub.graph.info");
    } catch {}
    // 브라우저에 기억한 값과 화면 폭은 화면이 뜬 뒤에만 알 수 있다 (서버 렌더링과 맞추기 위해)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInfoOpen(saved ? saved === "open" : !matchMedia("(max-width: 767px)").matches);
  }, []);
  const toggleInfo = () =>
    setInfoOpen((v) => {
      try {
        localStorage.setItem("hub.graph.info", v ? "closed" : "open");
      } catch {}
      return !v;
    });
  const [dark, setDark] = useState(true);
  const hover = useRef<FGNode | null>(null);
  // 점들이 멈추면 라이브러리가 다시 그리기를 쉬므로, 마우스를 올리는 등 강조가 바뀔 때 잠깐 다시 그리게 한다
  const redrawTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kick = useCallback((ms = 300) => {
    const g = fg.current;
    if (!g) return;
    g.autoPauseRedraw(false);
    if (redrawTimer.current) clearTimeout(redrawTimer.current);
    redrawTimer.current = setTimeout(() => fg.current?.autoPauseRedraw(true), ms);
  }, []);
  // 강조는 천천히 나타나고 천천히 사라진다: 0(강조 없음) ~ 1(완전히 강조) 사이를 FADE_MS 동안 부드럽게 오간다
  const hl = useRef<{ node: FGNode | null; from: number; dir: 1 | -1 | 0; start: number }>({ node: null, from: 0, dir: 0, start: 0 });
  const level = useCallback(() => {
    const h = hl.current;
    if (!h.dir) return 0;
    const p = Math.min(1, (performance.now() - h.start) / FADE_MS);
    const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2; // 처음과 끝이 부드럽게
    return h.dir === 1 ? h.from + (1 - h.from) * e : h.from * (1 - e);
  }, []);
  const setHover = useCallback(
    (n: FGNode | null) => {
      const cur = level();
      const h = hl.current;
      if (n) hl.current = { node: n, from: h.node && h.node.id !== n.id ? cur * 0.5 : cur, dir: 1, start: performance.now() };
      else hl.current = { ...h, from: cur, dir: -1, start: performance.now() };
      hover.current = n;
      kick(FADE_MS + 100);
    },
    [kick, level],
  );
  const router = useRouter();

  // 데이터 불러오기
  useEffect(() => {
    const p = new URLSearchParams({
      tags: opts.tags ? "1" : "0",
      files: opts.files ? "1" : "0",
      orphans: opts.orphans ? "1" : "0",
      all: opts.all ? "1" : "0",
      suggested: opts.suggested ? "1" : "0",
      color: opts.color,
    });
    if (opts.project) p.set("project", opts.project);
    let alive = true;
    fetch(`/api/graph?${p}`)
      .then((r) => r.json())
      .then((d: Data) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [opts, reloadKey]);

  // 라이트/다크 감지
  useEffect(() => {
    const read = () => setDark(document.documentElement.classList.contains("dark"));
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of data?.nodes ?? []) if (n.type === "note") counts.set(n.group, (counts.get(n.group) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([g], i) => [g, PALETTE[i % PALETTE.length]] as const);
  }, [data]);
  const colorOf = useMemo(() => new Map(groups), [groups]);

  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of data?.links ?? []) {
      const a = idOf(l.source);
      const b = idOf(l.target);
      if (!m.has(a)) m.set(a, new Set());
      if (!m.has(b)) m.set(b, new Set());
      m.get(a)!.add(b);
      m.get(b)!.add(a);
    }
    return m;
  }, [data]);

  // 그래프 그리기
  useEffect(() => {
    if (!box.current || !data) return;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    (async () => {
      const ForceGraph = (await import("force-graph")).default;
      if (disposed || !box.current) return;
      const g: ForceGraphType<FGNode, FGLink> = fg.current ?? new ForceGraph<FGNode, FGLink>(box.current);
      fg.current = g;
      const radius = (n: FGNode) => (n.type === "tag" ? 2.5 : 1.5) + Math.min(Math.sqrt(n.degree) * 0.7, 9);
      // 강조 중인 점과 이어진 점인지 (강조가 사라지는 동안에도 마지막 점 기준)
      const near = (n: FGNode) => {
        const h = hl.current.node;
        return !h || h.id === n.id || !!neighbors.get(h.id)?.has(n.id);
      };
      const touches = (l: FGLink) => {
        const h = hl.current.node;
        return !!h && (idOf(l.source) === h.id || idOf(l.target) === h.id);
      };
      const ink = dark ? "255,255,255" : "0,0,0";
      g.width(box.current.clientWidth)
        .height(box.current.clientHeight)
        .backgroundColor("rgba(0,0,0,0)")
        .nodeRelSize(1)
        .linkColor((l) => {
          const L = level();
          const base = dark ? 0.14 : 0.12;
          // 이어진 선은 점점 진하게, 나머지 선은 점점 흐리게
          // 이어진 선은 점점 옅은 파란빛으로, 나머지 선은 점점 흐리게
          return touches(l) ? `rgba(${HL_LINK},${base + (0.55 - base) * L})` : `rgba(${ink},${base * (1 - 0.75 * L)})`;
        })
        // AI 제안 태그는 점선
        .linkLineDash((l) => (l.kind === "suggested" ? [2, 2] : null))
        .linkWidth((l) => (touches(l) ? 0.6 + 0.4 * level() : 0.6))
        .nodeCanvasObject((n, ctx, scale) => {
          const r = radius(n);
          const L = level();
          const h = hl.current.node;
          const isHover = !!h && h.id === n.id;
          // 강조와 상관없는 점은 점점 흐려지되 희미하게는 남는다
          const fade = near(n) ? 1 : 1 - 0.8 * L;
          ctx.save();
          ctx.globalAlpha = fade;
          ctx.beginPath();
          // 노트는 동그라미, 노트가 아닌 문서(Notion·PDF 등)는 네모
          if (n.fileKind) ctx.rect(n.x! - r * 0.9, n.y! - r * 0.9, r * 1.8, r * 1.8);
          else ctx.arc(n.x!, n.y!, r, 0, 2 * Math.PI);
          const own = n.type === "tag" ? (dark ? "#e5e7eb" : "#6b7280") : n.type === "file" ? "#9ca3af" : (colorOf.get(n.group) ?? "#9ca3af");
          // 강조 중: 마우스를 올린 점은 푸른 회색, 이어진 점은 밝은 회색으로 서서히 바뀐다
          ctx.fillStyle = h && L > 0 && near(n) ? mix(own, isHover ? HL_NODE : dark ? "#d4d4d8" : "#52525b", L) : own;
          ctx.fill();
          if (n.type === "tag" && n.emoji) {
            ctx.font = `${Math.max(r * 1.6, 4)}px sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(n.emoji, n.x!, n.y!);
          }
          // 이름은 일정 이상 확대했을 때만 (멀리서는 글자 없음). 확대하는 동안 서서히 나타난다.
          // 단, 마우스를 올린 점의 이름은 멀리서도 서서히 보인다
          const zoomShow = Math.min(1, Math.max(0, (scale - LABEL_FROM) / (LABEL_FULL - LABEL_FROM)));
          const show = isHover ? Math.max(zoomShow, L) : zoomShow;
          if (show > 0) {
            const fs = isHover ? Math.max(13 / scale, 1.5) : Math.max(11 / scale, 1.5);
            ctx.font = `${fs}px -apple-system, "Apple SD Gothic Neo", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            ctx.globalAlpha = fade * show;
            ctx.fillStyle = `rgba(${ink},0.85)`;
            const label = n.type === "tag" && n.emoji ? `${n.emoji} ${n.label}` : n.label;
            ctx.fillText(label.length > 30 ? label.slice(0, 29) + "…" : label, n.x!, n.y! + r + 1);
          }
          ctx.restore();
        })
        .nodePointerAreaPaint((n, color, ctx) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(n.x!, n.y!, radius(n) + 2, 0, 2 * Math.PI);
          ctx.fill();
        })
        .onNodeHover((n) => {
          box.current!.style.cursor = n ? "pointer" : "grab";
          setHover(n ?? null);
        })
        .onNodeClick((n) => {
          if (n.type === "tag") router.push(`/search?tag=${encodeURIComponent(n.tag!)}`);
          else if (n.itemId) router.push(`/items/${n.itemId}`);
        })
        // 다크 모드: 태그·연결 많은 문서 주위에 빛을 퍼뜨린다. 빛이 겹칠수록(더하기 합성) 밝아져 자료가 몰린 곳이 성운처럼 보인다.
        // 라이트 모드는 흰 배경 그대로 (빛 없음)
        .onRenderFramePre((ctx) => {
          if (!dark) return;
          const nodes = g.graphData().nodes as FGNode[];
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          for (const n of nodes) {
            if (n.x == null || n.y == null) continue;
            const glow = near(n) ? 1 : 1 - level();
            if (glow <= 0.01) continue;
            const isTag = n.type === "tag";
            if (!isTag && n.degree < 2) continue;
            const r = (isTag ? 10 : 5) + Math.sqrt(n.degree) * (isTag ? 5 : 2.5);
            const color = isTag ? "196,181,253" : hexToRgb(colorOf.get(n.group) ?? "#9ca3af");
            const a = Math.min(isTag ? 0.05 + n.degree * 0.004 : 0.03 + n.degree * 0.003, isTag ? 0.22 : 0.12) * glow;
            const grad = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, r);
            grad.addColorStop(0, `rgba(${color},${a})`);
            grad.addColorStop(1, `rgba(${color},0)`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
            ctx.fill();
          }
          ctx.restore();
        })
        .cooldownTicks(200)
        .graphData({ nodes: data.nodes.map((n) => ({ ...n })), links: data.links.map((l) => ({ ...l })) });
      // 점끼리 더 밀어내고 연결선은 적당히 길게 (Obsidian 과 비슷한 퍼짐)
      g.d3Force("charge")?.strength?.(-60);
      g.d3Force("link")?.distance?.(28);
      g.onEngineStop(() => {});
      setTimeout(() => !disposed && g.zoomToFit(600, 40), 800);
      ro = new ResizeObserver(() => box.current && g.width(box.current.clientWidth).height(box.current.clientHeight));
      ro.observe(box.current);
    })();
    return () => {
      disposed = true;
      ro?.disconnect();
    };
  }, [data, dark, colorOf, neighbors, router, setHover, level]);

  useEffect(
    () => () => {
      fg.current?._destructor();
      fg.current = null;
    },
    [],
  );

  const find = useCallback(() => {
    const g = fg.current;
    if (!g || !q.trim()) return;
    const t = q.trim().normalize("NFC").toLowerCase();
    const n = (g.graphData().nodes as FGNode[]).find((x) => x.label.toLowerCase().includes(t));
    if (n && n.x != null) {
      setHover(n);
      g.centerAt(n.x, n.y, 600);
      g.zoom(4, 600);
    }
  }, [q, setHover]);

  return (
    <div className="relative h-full w-full">
      <div ref={box} className="absolute inset-0" />
      <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full border bg-background/80 px-2 py-1 backdrop-blur">
        <Search className="size-4 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && find()}
          placeholder="노트 찾기"
          className="w-40 bg-transparent text-sm outline-none"
        />
      </div>
      <div className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] rounded-panel border bg-background/80 text-xs backdrop-blur sm:max-w-[60%]">
        <button type="button" onClick={toggleInfo} aria-expanded={infoOpen} className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-muted-foreground hover:text-foreground">
          <ChevronDown className={`size-3.5 shrink-0 transition-transform ${infoOpen ? "" : "-rotate-90"}`} />
          {data ? (
            <span className="truncate">
              {opts.all ? "문서" : "노트"} {data.stats.notes.toLocaleString()} · 연결 {data.stats.links.toLocaleString()}
              {opts.tags && ` · 태그 ${data.stats.tags}`}
              {opts.suggested && ` · AI 제안 ${data.stats.suggested}개(점선)`}
            </span>
          ) : (
            <span>불러오는 중…</span>
          )}
        </button>
        {infoOpen && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 pb-2">
            {groups.slice(0, 10).map(([g, c]) => (
              <span key={g} className="flex max-w-48 items-center gap-1" title={g}>
                <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: c }} />
                <span className="truncate">{g}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      {data && !data.nodes.length && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
          표시할 연결이 없습니다. 노트 본문이 색인되어야 [[링크]]와 태그가 보입니다.
        </div>
      )}
    </div>
  );
}
