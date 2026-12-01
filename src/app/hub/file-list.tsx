"use client";

import { ChevronRight, FileCode, FileImage, FileText, Folder, LayoutGrid, List, NotebookPen, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CoverImage } from "@/components/cover-image";
import { SourceIcon, StateBadge } from "@/components/hub-ui";
import { bytes, relTime } from "@/lib/format";
import type { Entry, FileEntry, GroupEntry } from "@/server/browse";
import { CATEGORY_LABEL, isCategory } from "@/server/category-labels";

const CLOUD = new Set(["gdrive", "notion", "github", "figma"]);
const VIEW_KEY = "hub.fileView";

function KindIcon({ kind }: { kind: string }) {
  const cls = "size-4 shrink-0 text-muted-foreground";
  if (kind === "image") return <FileImage className={cls} />;
  if (kind === "code") return <FileCode className={cls} />;
  if (kind === "note") return <NotebookPen className={cls} />;
  return <FileText className={cls} />;
}

/** "코드 12 · 데이터 3" (많은 순 둘까지, 나머지는 "외 N") */
const catSummary = (g: GroupEntry) => {
  const list = Object.entries(g.cats).sort((a, b) => b[1] - a[1]);
  const head = list.slice(0, 2).map(([c, n]) => `${isCategory(c) ? CATEGORY_LABEL[c] : c} ${n}`);
  const more = list.slice(2).reduce((a, [, n]) => a + n, 0);
  return [...head, ...(more ? [`외 ${more}`] : [])].join(" · ");
};

/**
 * 가운데 파일 목록: 이 위치 안에서 바로 거르기, 목록/격자 보기(격자는 이 Mac 에 받아져 있는 사진만 작게 보여 줌).
 * 문서·노트·사진은 하나씩, 코드·데이터는 폴더 한 줄로 묶어 온다 (listEntries). 폴더 안(fold)에서는 코드·데이터를 접어 둔다.
 * 넓은 화면에서는 파일을 누르면 오른쪽에 미리보기, 좁은 화면에서는 항목 화면으로.
 */
export function FileList({ entries, fold, selected, itemHref }: { entries: Entry[]; fold: boolean; selected: number | null; itemHref: Record<number, string> }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [view, setView] = useState<"list" | "grid">("list");
  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "grid" || v === "list") requestAnimationFrame(() => setView(v));
    } catch {}
  }, []);
  const pick = (v: "list" | "grid") => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };
  const open = (e: React.MouseEvent, id: number) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // 새 탭 열기는 그대로
    e.preventDefault();
    if (window.matchMedia("(min-width: 1024px)").matches) router.push(itemHref[id], { scroll: false });
    else router.push(`/items/${id}`);
  };
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = (r: Entry) => (r.type === "file" ? `${r.title} ${r.path}` : `${r.name} ${r.trail}`).toLowerCase();
  const shown = words.length ? entries.filter((r) => words.every((w) => text(r).includes(w))) : entries;
  // 폴더 안: 하나씩 볼 파일(문서 등)이 있으면 코드·데이터 파일은 아래에 접어 둔다 (코드만 있는 폴더는 그대로 다 보여 준다)
  const docs = fold ? shown.filter((r) => r.type === "group" || !r.folded) : shown;
  const rest = fold ? (shown.filter((r) => r.type === "file" && r.folded) as FileEntry[]) : [];
  const [main, folded] = fold && docs.length && rest.length ? [docs, rest] : [shown, []];

  const listRow = (r: Entry) =>
    r.type === "group" ? (
      <li key={`g${r.folderId}`}>
        <Link href={`/hub?f=${r.folderId}`} className="flex items-center gap-2 px-2 py-2 text-sm hover:bg-muted" title={`${r.trail ? `${r.trail} / ` : ""}${r.name}`}>
          <Folder className="size-4 shrink-0 text-primary/70" />
          <span className="min-w-0 flex-1 truncate">
            {r.name}
            <span className="ml-1.5 text-xs text-muted-foreground sm:hidden">{r.count}개</span>
            {r.trail && <span className="ml-2 text-xs text-muted-foreground">{r.trail}</span>}
          </span>
          <span className="glass-btn hidden max-w-48 shrink-0 truncate rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground sm:inline">
            {catSummary(r)}
          </span>
          <span className="hidden w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">{r.size ? bytes(r.size) : ""}</span>
          <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">{relTime(r.modifiedAt)}</span>
        </Link>
      </li>
    ) : (
      <li key={r.id}>
        <Link href={itemHref[r.id]} onClick={(e) => open(e, r.id)} scroll={false} className={`flex items-center gap-2 px-2 py-2 text-sm ${selected === r.id ? "bg-primary/10" : "hover:bg-muted"}`}>
          <KindIcon kind={r.kind} />
          <span className="min-w-0 flex-1 truncate">{r.title}</span>
          <StateBadge state={r.state} sourceStatus={r.sourceStatus} noContentReason={r.noContentReason} />
          <span className="hidden w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">{r.size ? bytes(r.size) : ""}</span>
          <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">{relTime(r.modifiedAt)}</span>
        </Link>
      </li>
    );

  const tile = (r: Entry) =>
    r.type === "group" ? (
      <li key={`g${r.folderId}`}>
        <Link href={`/hub?f=${r.folderId}`} className="block rounded-item border p-1.5 text-xs hover:bg-muted" title={`${r.trail ? `${r.trail} / ` : ""}${r.name}`}>
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-item bg-muted">
            <Folder className="size-6 text-primary/70" />
            <span className="px-2 text-center text-[10px] text-muted-foreground">{catSummary(r)}</span>
          </div>
          <p className="mt-1.5 flex items-center gap-1">
            <SourceIcon kind={r.sourceKind} className="size-3 shrink-0" />
            <span className="truncate">{r.name}</span>
          </p>
          <p className="text-muted-foreground">{relTime(r.modifiedAt)}</p>
        </Link>
      </li>
    ) : (
      <li key={r.id}>
        <Link href={itemHref[r.id]} onClick={(e) => open(e, r.id)} scroll={false} className={`block rounded-item border p-1.5 text-xs ${selected === r.id ? "border-primary bg-primary/10" : "hover:bg-muted"}`}>
          {/* 이 Mac 에 받아져 있는 사진만 작게 보여 준다 (iCloud 에만 있는 파일을 열면 내려받기가 시작되므로) */}
          {r.kind === "image" && r.state === "ok" && !CLOUD.has(r.sourceKind) ? (
            <CoverImage src={`/api/items/${r.id}/file`} className="aspect-square w-full rounded-item" />
          ) : (
            <div className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-item bg-muted">
              <KindIcon kind={r.kind} />
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground">{r.ext}</span>
            </div>
          )}
          <p className="mt-1.5 flex items-center gap-1">
            <SourceIcon kind={r.sourceKind} className="size-3 shrink-0" />
            <span className="truncate">{r.title}</span>
          </p>
          <p className="text-muted-foreground">{relTime(r.modifiedAt)}</p>
        </Link>
      </li>
    );

  const block = (list: Entry[]) =>
    view === "list" ? <ul className="divide-y">{list.map(listRow)}</ul> : <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{list.map(tile)}</ul>;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <label className="flex h-8 flex-1 items-center gap-2 rounded-full border px-3 text-sm focus-within:ring-2 focus-within:ring-ring/50">
          <Search className="size-3.5 text-muted-foreground" />
          <input id="hub-filter" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이 목록에서 거르기" className="min-w-0 flex-1 bg-transparent outline-none" />
        </label>
        <div className="glass flex gap-0.5 rounded-full border p-0.5">
          <button type="button" onClick={() => pick("list")} className={`flex size-7 items-center justify-center rounded-full border ${view === "list" ? "glass-btn" : "border-transparent text-muted-foreground hover:text-foreground"}`} aria-label="목록으로 보기" aria-pressed={view === "list"}>
            <List className="size-4" />
          </button>
          <button type="button" onClick={() => pick("grid")} className={`flex size-7 items-center justify-center rounded-full border ${view === "grid" ? "glass-btn" : "border-transparent text-muted-foreground hover:text-foreground"}`} aria-label="격자로 보기" aria-pressed={view === "grid"}>
            <LayoutGrid className="size-4" />
          </button>
        </div>
      </div>
      {words.length > 0 && <p className="text-xs text-muted-foreground">{shown.length}개 · 이 화면에 불러온 목록 안에서만 거릅니다</p>}
      {!shown.length && <p className="py-6 text-center text-sm text-muted-foreground">파일이 없습니다.</p>}
      {main.length > 0 && block(main)}
      {folded.length > 0 && (
        <details className="group" open={words.length > 0 || folded.some((r) => r.id === selected)}>
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-item px-2 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
            코드·데이터 등 파일 {folded.length}개
          </summary>
          <div className="mt-1">{block(folded)}</div>
        </details>
      )}
    </div>
  );
}
