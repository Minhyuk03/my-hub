/**
 * 허브 파일 탐색 (/hub): 소스별 폴더 나무, 위치(폴더·소스·분류·태그·최근)별 파일 목록.
 * 폴더의 부모는 경로로 정한다 (folders 에 부모 열이 없음). 폴더 1~2천 개 정도라 한 번에 읽는다.
 */
import path from "node:path";
import type { Db } from "./db";
import { CATEGORIES, isFolded, type Category } from "./category-labels";
import { nfc } from "./search/text";

/** virtual: 이름 규칙으로 묶은 가상 폴더 (id 는 음수, 실제 폴더·원본은 그대로). items: 그 안으로 옮겨 보여 줄 파일 */
export type TreeNode = { id: number; sourceId: number; name: string; parentId: number | null; direct: number; total: number; virtual?: boolean; items?: number[] };
export type SourceRoot = { id: number; name: string; kind: string; status: string; rootFolderId: number | null; total: number };

/** 소스별 폴더 나무 (부모·바로 든 파일 수·하위 포함 파일 수). groups: 이름 규칙으로 형제 폴더 묶기 (applyFolderGroups) */
export function folderTree(db: Db, groups: Record<string, string> = {}): { sources: SourceRoot[]; nodes: TreeNode[] } {
  const srcs = db.$client
    .prepare(`SELECT id, name, kind, status, root_path AS root FROM sources WHERE enabled = 1 ORDER BY id`)
    .all() as { id: number; name: string; kind: string; status: string; root: string }[];
  const rows = db.$client.prepare(`SELECT id, source_id AS sourceId, path, name FROM folders WHERE state = 'ok'`).all() as { id: number; sourceId: number; path: string; name: string }[];
  const counts = new Map(
    (db.$client.prepare(`SELECT folder_id AS id, count(*) AS n FROM items WHERE state != 'deleted' AND folder_id IS NOT NULL GROUP BY folder_id`).all() as { id: number; n: number }[]).map((r) => [r.id, r.n]),
  );
  // 폴더 없이 소스 맨 위에 있는 파일은 그 소스의 맨 위 폴더에 센다
  const loose = new Map(
    (db.$client.prepare(`SELECT source_id AS id, count(*) AS n FROM items WHERE state != 'deleted' AND folder_id IS NULL GROUP BY source_id`).all() as { id: number; n: number }[]).map((r) => [r.id, r.n]),
  );
  const byPath = new Map(rows.map((r) => [`${r.sourceId}\u0000${r.path}`, r]));
  const rootOf = new Map(srcs.map((s) => [s.id, byPath.get(`${s.id}\u0000${s.root}`)?.id ?? null]));
  const nodes: TreeNode[] = rows.map((r) => {
    const isRoot = rootOf.get(r.sourceId) === r.id;
    const parent = isRoot ? null : (byPath.get(`${r.sourceId}\u0000${path.dirname(r.path)}`)?.id ?? null);
    return { id: r.id, sourceId: r.sourceId, name: r.name, parentId: parent, direct: (counts.get(r.id) ?? 0) + (isRoot ? (loose.get(r.sourceId) ?? 0) : 0), total: 0 };
  });
  // 하위 포함 개수: 자식부터 부모로 더해 올린다
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = (n: TreeNode) => {
    let d = 0;
    for (let p = n.parentId; p != null && d < 200; p = byId.get(p)?.parentId ?? null) d++;
    return d;
  };
  for (const n of nodes) n.total = n.direct;
  for (const n of [...nodes].sort((a, b) => depth(b) - depth(a))) if (n.parentId != null) byId.get(n.parentId)!.total += n.total;
  // 소스 맨 위 폴더 아래 폴더만 남긴다 (소스 밖의 폴더 기록은 나무에 안 넣음)
  const inTree = nodes.filter((n) => n.parentId != null || rootOf.get(n.sourceId) === n.id);
  return {
    sources: srcs.map((s) => {
      const rootId = rootOf.get(s.id) ?? null;
      return { id: s.id, name: s.name, kind: s.kind, status: s.status, rootFolderId: rootId, total: rootId ? (byId.get(rootId)?.total ?? 0) : 0 };
    }),
    nodes: applyFolderGroups(inTree, groups, groupFiles(db, groups)).sort((a, b) => a.name.localeCompare(b.name, "ko")),
  };
}

type GroupFile = { id: number; folderId: number; title: string };

/** 폴더 묶기 규칙의 앞말로 시작하는 파일 (폴더 안에 든 것만) */
function groupFiles(db: Db, rules: Record<string, string>): GroupFile[] {
  const prefixes = Object.keys(rules).map(nfc).filter(Boolean);
  if (!prefixes.length) return [];
  return db.$client
    .prepare(`SELECT id, folder_id AS folderId, title FROM items WHERE state != 'deleted' AND folder_id IS NOT NULL AND (${prefixes.map(() => `title LIKE ? ESCAPE '\\'`).join(" OR ")})`)
    .all(...prefixes.map((x) => `${x.replace(/[\\%_]/g, "\\$&")}%`)) as GroupFile[];
}

/**
 * 폴더 묶기: 같은 폴더 안에서 이름이 규칙의 앞말로 시작하는 폴더·파일이 합쳐 둘 이상이면 가상 폴더 하나로 묶는다.
 * 예) { RISE: "RISE 사업단" } → "RISE 3D Printing 교육"(페이지·하위 폴더), "RISE 관광콘텐츠 개발 프로젝트" 가 "RISE 사업단" 아래로.
 * 허브 화면에서만 묶는다 (Notion·iCloud 원본, 색인 경로는 그대로).
 * 가상 폴더 id = -(묶인 폴더 중 가장 작은 id), 폴더 없이 파일만 묶이면 -(10억 + 가장 작은 파일 id)
 */
export function applyFolderGroups(nodes: TreeNode[], rules: Record<string, string>, files: GroupFile[] = []): TreeNode[] {
  const list = Object.entries(rules)
    .map(([prefix, name]) => [nfc(prefix).toLowerCase(), nfc(name)] as const)
    .filter(([prefix, name]) => prefix && name);
  if (!list.length) return nodes;
  const out = nodes.map((n) => ({ ...n }));
  const byId = new Map(out.map((n) => [n.id, n]));
  const match = (name: string) => {
    const n = nfc(name);
    return list.find(([prefix, group]) => n.toLowerCase().startsWith(prefix) && n !== group)?.[1];
  };
  const sets = new Map<string, { parent: TreeNode; group: string; folders: TreeNode[]; files: number[] }>();
  const setFor = (parent: TreeNode, group: string) => {
    const k = `${parent.id}\u0000${group}`;
    let v = sets.get(k);
    if (!v) sets.set(k, (v = { parent, group, folders: [], files: [] }));
    return v;
  };
  for (const n of out) {
    const parent = n.parentId != null ? byId.get(n.parentId) : undefined; // 소스 맨 위 폴더는 묶지 않는다
    const group = parent && match(n.name);
    if (parent && group) setFor(parent, group).folders.push(n);
  }
  for (const f of files) {
    const parent = byId.get(f.folderId);
    const group = parent && match(f.title);
    if (parent && group) setFor(parent, group).files.push(f.id);
  }
  for (const { parent, group, folders, files: ids } of sets.values()) {
    if (folders.length + ids.length < 2) continue;
    const id = folders.length ? -Math.min(...folders.map((m) => m.id)) : -(1_000_000_000 + Math.min(...ids));
    out.push({ id, sourceId: parent.sourceId, name: group, parentId: parent.id, direct: ids.length, total: ids.length + folders.reduce((a, m) => a + m.total, 0), virtual: true, items: ids });
    for (const m of folders) m.parentId = id;
  }
  return out;
}

export type Place =
  | { kind: "recent" }
  /** only: 이 파일만 (가상 폴더), hide: 이 파일은 빼고 (가상 폴더로 옮겨 보여 주는 파일) */
  | { kind: "folder"; id: number; only?: number[]; hide?: number[] }
  | { kind: "category"; category: Category }
  | { kind: "tag"; tag: string };
export type Sort = "date" | "name" | "size";

export type FileRow = {
  id: number;
  title: string;
  path: string;
  kind: string;
  ext: string;
  size: number;
  state: string;
  category: string | null;
  modifiedAt: number | null;
  sourceKind: string;
  sourceStatus: string;
  noContentReason: string | null;
  folderId: number | null;
  sourceId: number;
};

/** 한 위치의 파일 목록. 폴더는 바로 든 파일만 (하위 폴더는 따로 보여 준다), 소스 맨 위 폴더면 폴더 없는 파일도 */
export function listFiles(db: Db, place: Place, opts: { sort?: Sort; limit?: number; offset?: number; since?: number } = {}): { rows: FileRow[]; total: number } {
  const where = [`i.state != 'deleted'`];
  const params: unknown[] = [];
  if (place.kind === "folder" && place.only) {
    where.push(`i.id IN (SELECT value FROM json_each(?))`);
    params.push(JSON.stringify(place.only));
  } else if (place.kind === "folder") {
    if (place.hide?.length) {
      where.push(`i.id NOT IN (SELECT value FROM json_each(?))`);
      params.push(JSON.stringify(place.hide));
    }
    const root = db.$client
      .prepare(`SELECT s.id FROM folders f JOIN sources s ON s.id = f.source_id WHERE f.id = ? AND f.path = s.root_path`)
      .pluck()
      .get(place.id) as number | undefined;
    if (root) {
      where.push(`(i.folder_id = ? OR (i.folder_id IS NULL AND i.source_id = ?))`);
      params.push(place.id, root);
    } else {
      where.push(`i.folder_id = ?`);
      params.push(place.id);
    }
  } else if (place.kind === "category") {
    where.push(`i.category = ?`);
    params.push(place.category);
  } else if (place.kind === "tag") {
    where.push(`i.id IN (SELECT it.item_id FROM v_item_tags it JOIN tags g ON g.id = it.tag_id WHERE g.name = ?)`);
    params.push(nfc(place.tag));
  } else {
    where.push(`i.modified_at >= ?`);
    params.push(opts.since ?? Date.now() - 30 * 86400_000);
  }
  const order = opts.sort === "name" ? `i.title COLLATE NOCASE ASC` : opts.sort === "size" ? `i.size DESC` : `i.modified_at DESC`;
  const rows = db.$client
    .prepare(
      `SELECT i.id, i.title, i.path, i.kind, i.ext, i.size, i.state, i.category, i.modified_at AS modifiedAt, i.no_content_reason AS noContentReason, i.folder_id AS folderId, i.source_id AS sourceId,
              s.kind AS sourceKind, s.status AS sourceStatus, count(*) OVER () AS total
       FROM items i JOIN sources s ON s.id = i.source_id
       WHERE ${where.join(" AND ")} AND s.enabled = 1
       ORDER BY ${order}, i.id
       LIMIT ? OFFSET ?`,
    )
    .all(...params, opts.limit ?? 100, opts.offset ?? 0) as (FileRow & { total: number })[];
  return { rows, total: rows[0]?.total ?? 0 };
}

/** folded: 하나씩 보여 주지 않고 폴더로 묶을 파일 (foldRule) */
export type FileEntry = FileRow & { type: "file"; folded: boolean };
export type GroupEntry = {
  type: "group";
  folderId: number;
  name: string;
  /** 위 경로 (소스 맨 위 폴더부터, 묶은 폴더는 빼고) */
  trail: string;
  count: number;
  cats: Record<string, number>;
  size: number;
  modifiedAt: number | null;
  sourceKind: string;
};
export type Entry = FileEntry | GroupEntry;

/**
 * 어떤 파일을 폴더로 묶을지.
 * - 문서(pdf·docx·hwpx …)는 늘 하나씩
 * - 코드·데이터·기타는 늘 묶는다
 * - 노트·사진은 코드 폴더(바로 든 파일 중 코드가 2개 이상이고 절반 이상인 폴더) 안이나 그 아래에 있으면 묶는다
 *   (앱 프로젝트의 README·아이콘·웹 이미지 같은 것). 그 밖의 노트·사진은 하나씩
 * rich: 하나씩 보여 줄 파일이 (하위 포함) 든 폴더. 묶을 폴더를 정할 때 여기까지는 올라가지 않는다
 */
function foldRule(db: Db, nodes: TreeNode[], rootOf: Map<number, number | null>) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const direct = new Map<number, Record<string, number>>();
  for (const r of db.$client
    .prepare(
      `SELECT i.folder_id AS f, i.source_id AS s, coalesce(i.category, 'other') AS c, count(*) AS n FROM items i JOIN sources s ON s.id = i.source_id
       WHERE i.state != 'deleted' AND s.enabled = 1 GROUP BY 1, 2, 3`,
    )
    .all() as { f: number | null; s: number; c: string; n: number }[]) {
    const f = r.f ?? rootOf.get(r.s);
    if (f == null) continue;
    const m = direct.get(f) ?? {};
    m[r.c] = (m[r.c] ?? 0) + r.n;
    direct.set(f, m);
  }
  const isCode = (f: number) => {
    const m = direct.get(f);
    if (!m) return false;
    const all = Object.values(m).reduce((a, b) => a + b, 0);
    return (m.code ?? 0) >= 2 && (m.code ?? 0) * 2 >= all;
  };
  const codeish = new Map<number, boolean>();
  const inCode = (f: number): boolean => {
    const hit = codeish.get(f);
    if (hit != null) return hit;
    codeish.set(f, false); // 순환 방지
    const n = byId.get(f);
    const v = isCode(f) || (n?.parentId != null && inCode(n.parentId));
    codeish.set(f, v);
    return v;
  };
  const folded = (category: string | null, folder: number | null) => {
    if (category === "doc") return false;
    if (isFolded(category)) return true;
    return folder != null && inCode(folder);
  };
  const rich = new Set<number>();
  for (const [f, m] of direct) {
    const individual = (m.doc ?? 0) > 0 || (((m.note ?? 0) > 0 || (m.media ?? 0) > 0) && !inCode(f));
    if (!individual) continue;
    for (let n = byId.get(f); n && !rich.has(n.id); n = n.parentId != null ? byId.get(n.parentId) : undefined) rich.add(n.id);
  }
  return { folded, rich, byId };
}

/**
 * 허브 가운데 목록. 폴더 위치는 그 폴더의 파일 그대로 (묶을 파일은 화면이 아래에 접어 둔다).
 * 최근·분류·태그는 문서는 하나씩, 코드·데이터(와 코드 폴더 안의 노트·사진)는 폴더 하나로 묶는다 (foldRule).
 * 묶을 폴더: 파일이 든 폴더에서 시작해, 위 폴더 안(하위 포함)에 하나씩 보여 줄 파일이 없으면 계속 올라간다
 * (앱 프로젝트가 Sources/Views/Models… 로 따로따로 나오지 않게. 소스 맨 위 폴더까지는 올라가지 않는다).
 */
export function listEntries(
  db: Db,
  place: Place,
  tree: { sources: SourceRoot[]; nodes: TreeNode[] },
  opts: { sort?: Sort; limit?: number; offset?: number } = {},
): { entries: Entry[]; total: number; files: number } {
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  const rootOf = new Map(tree.sources.map((x) => [x.id, x.rootFolderId]));
  const { folded, rich, byId } = foldRule(db, tree.nodes, rootOf);
  const folderOf = (r: FileRow) => r.folderId ?? rootOf.get(r.sourceId) ?? null;
  if (place.kind === "folder") {
    const { rows, total } = listFiles(db, place, { sort: opts.sort, limit, offset });
    return { entries: rows.map((r) => ({ ...r, type: "file" as const, folded: folded(r.category, folderOf(r)) })), total, files: total };
  }
  const { rows } = listFiles(db, place, { sort: opts.sort, limit: -1 });
  const srcKind = new Map(tree.sources.map((x) => [x.id, x.kind]));

  const groupOf = (r: FileRow): number | null => {
    let n = byId.get(folderOf(r) ?? NaN);
    if (!n) return null;
    for (let up = n.parentId != null ? byId.get(n.parentId) : undefined; up && up.parentId != null && !rich.has(up.id); up = up.parentId != null ? byId.get(up.parentId) : undefined) n = up;
    return n.id;
  };

  const entries: Entry[] = [];
  const groups = new Map<number, { entry: GroupEntry; first: FileRow }>();
  for (const r of rows) {
    const g = folded(r.category, folderOf(r)) ? groupOf(r) : null;
    if (g == null) {
      entries.push({ ...r, type: "file", folded: false });
      continue;
    }
    let cur = groups.get(g);
    if (!cur) {
      const trail = folderTrail(tree.nodes, g);
      cur = {
        first: r,
        entry: { type: "group", folderId: g, name: trail.at(-1)?.name ?? "", trail: trail.slice(0, -1).map((n) => n.name).join(" / "), count: 0, cats: {}, size: 0, modifiedAt: null, sourceKind: srcKind.get(r.sourceId) ?? "" },
      };
      groups.set(g, cur);
    }
    const e = cur.entry;
    e.count++;
    e.size += r.size ?? 0;
    e.modifiedAt = Math.max(e.modifiedAt ?? 0, r.modifiedAt ?? 0) || null;
    const c = r.category ?? "other";
    e.cats[c] = (e.cats[c] ?? 0) + 1;
  }
  // 파일이 하나뿐인 묶음은 그냥 그 파일로
  for (const { entry, first } of groups.values()) entries.push(entry.count === 1 ? { ...first, type: "file", folded: true } : entry);

  const nameOf = (e: Entry) => (e.type === "file" ? e.title : e.name);
  entries.sort((a, b) =>
    opts.sort === "name"
      ? nameOf(a).localeCompare(nameOf(b), "ko")
      : opts.sort === "size"
        ? (b.size ?? 0) - (a.size ?? 0)
        : (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0),
  );
  return { entries: entries.slice(offset, offset + limit), total: entries.length, files: rows.length };
}

/** 분류별 파일 수 */
export function categoryCounts(db: Db): Record<Category, number> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const r of db.$client
    .prepare(`SELECT i.category AS c, count(*) AS n FROM items i JOIN sources s ON s.id = i.source_id WHERE i.state != 'deleted' AND s.enabled = 1 GROUP BY i.category`)
    .all() as { c: string; n: number }[])
    if (r.c && r.c in out) out[r.c as Category] = r.n;
  return out;
}

/** 폴더의 위 경로 (소스 맨 위 폴더부터) — 화면 위 경로 표시용 */
export function folderTrail(nodes: TreeNode[], id: number): TreeNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: TreeNode[] = [];
  for (let n = byId.get(id); n && out.length < 200; n = n.parentId != null ? byId.get(n.parentId) : undefined) out.unshift(n);
  return out;
}
