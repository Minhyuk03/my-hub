import { BookOpen, Cloud, ExternalLink, GitBranch, MessagesSquare, PenTool, FileCode, FileImage, FileText, Folder, HardDrive, NotebookPen, Triangle } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { OriginalLink } from "@/server/items/original";
import { displayState, SOURCE_KIND_LABEL, SOURCE_STATUS_LABEL } from "@/lib/labels";
import { relTime, shortPath } from "@/lib/format";
import { cn } from "@/lib/utils";

export function SourceIcon({ kind, className }: { kind: string; className?: string }) {
  const Icon = kind === "external" ? HardDrive : kind === "icloud" ? Cloud : kind === "obsidian" ? NotebookPen : kind === "gdrive" ? Triangle : kind === "notion" ? BookOpen : kind === "github" ? GitBranch : kind === "figma" ? PenTool : kind === "ai" ? MessagesSquare : Folder;
  return (
    <span title={SOURCE_KIND_LABEL[kind] ?? kind}>
      <Icon className={cn("size-4 shrink-0 text-muted-foreground", className)} aria-label={SOURCE_KIND_LABEL[kind] ?? kind} />
    </span>
  );
}

export function KindIcon({ kind }: { kind: string }) {
  const Icon = kind === "code" ? FileCode : kind === "image" ? FileImage : FileText;
  return <Icon className="size-4 shrink-0 text-muted-foreground" />;
}

export function StateBadge({ state, sourceStatus, noContentReason }: { state: string; sourceStatus: string; noContentReason?: string | null }) {
  const d = displayState(state, sourceStatus, noContentReason);
  if (d.tone === "ok") return null;
  return (
    <Badge variant={d.tone === "bad" ? "destructive" : "outline"} className="shrink-0 font-normal">
      {d.label}
    </Badge>
  );
}

export function SourceStatusBadge({ status }: { status: string }) {
  const variant = status === "ok" ? "secondary" : status === "syncing" ? "outline" : "destructive";
  return <Badge variant={variant}>{SOURCE_STATUS_LABEL[status] ?? status}</Badge>;
}

/** 하이라이트 위치에 맞춰 <mark> 로 감싼다 */
export function Highlighted({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const parts: React.ReactNode[] = [];
  let pos = 0;
  ranges.forEach(([s, e], i) => {
    if (s > pos) parts.push(text.slice(pos, s));
    parts.push(
      <mark key={i} className="rounded-xs bg-yellow-200 px-0.5 text-foreground dark:bg-yellow-700/60">
        {text.slice(s, e)}
      </mark>,
    );
    pos = e;
  });
  parts.push(text.slice(pos));
  return <>{parts}</>;
}

export type ItemRowData = {
  id: number;
  title: string;
  path: string;
  kind: string;
  state: string;
  modifiedAt: number | null;
  sourceKind: string;
  sourceStatus: string;
  noContentReason?: string | null;
};

export function ItemRow({ item, open, children }: { item: ItemRowData; open?: OriginalLink | null; children?: React.ReactNode }) {
  // 줄 전체가 상세 페이지 링크(after: 로 덮음). 원본 열기 링크는 그 위에 따로 놓는다 (링크 안에 링크를 넣지 않게)
  return (
    <div className="relative rounded-item px-2 py-2 hover:bg-muted">
      <div className="flex items-center gap-2">
        <SourceIcon kind={item.sourceKind} />
        <Link href={`/items/${item.id}`} className="truncate font-medium after:absolute after:inset-0 after:content-['']">
          {item.title}
        </Link>
        <StateBadge state={item.state} sourceStatus={item.sourceStatus} noContentReason={item.noContentReason} />
        {open && <OpenOriginal link={open} className="relative z-10 ml-auto" />}
        <span className={`${open ? "" : "ml-auto "}shrink-0 text-xs text-muted-foreground`}>{relTime(item.modifiedAt)}</span>
      </div>
      <div className="truncate pl-6 text-xs text-muted-foreground">{shortPath(item.path)}</div>
      {children}
    </div>
  );
}

/** 원본(Notion·Obsidian·PDF 등)으로 바로 가는 작은 유리 버튼 */
export function OpenOriginal({ link, className = "" }: { link: OriginalLink; className?: string }) {
  return (
    <a
      href={link.href}
      {...(link.newTab ? { target: "_blank", rel: "noreferrer" } : {})}
      title={`${link.label}에서 원본 열기`}
      className={`glass-btn inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium text-foreground ${className}`}
    >
      {link.label}
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}
