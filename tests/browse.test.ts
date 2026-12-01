import { describe, expect, it } from "vitest";
import { applyFolderGroups, categoryCounts, folderTrail, folderTree, listEntries, listFiles, type TreeNode } from "@/server/browse";
import { recomputeCategories } from "@/server/category";
import { runScan } from "@/server/sync/scanner";
import { addSource, deps, testDb, tmpDir, write } from "./helpers";

async function setup() {
  const db = testDb();
  const root = tmpDir();
  write(root, "맨위.md", "a");
  write(root, "수업/1주차.md", "b");
  write(root, "수업/과제/보고서.md", "c");
  write(root, "수업/과제/코드.py", "print(1)");
  const src = addSource(db, root);
  await runScan(db, src.id, deps());
  return { db, src };
}

describe("허브 파일 탐색", () => {
  it("폴더 나무: 부모를 경로로 잇고, 하위 포함 개수를 센다", async () => {
    const { db, src } = await setup();
    const t = folderTree(db);
    const s = t.sources.find((x) => x.id === src.id)!;
    expect(s.total).toBe(4);
    const byName = (n: string) => t.nodes.find((x) => x.name === n)!;
    expect(byName("수업")).toMatchObject({ parentId: s.rootFolderId, direct: 1, total: 3 });
    expect(byName("과제")).toMatchObject({ parentId: byName("수업").id, direct: 2, total: 2 });
    expect(folderTrail(t.nodes, byName("과제").id).map((n) => n.name).slice(1)).toEqual(["수업", "과제"]);
  });

  it("파일 목록: 폴더는 바로 든 파일만, 정렬·분류·최근", async () => {
    const { db } = await setup();
    const t = folderTree(db);
    const gwaje = t.nodes.find((x) => x.name === "과제")!;
    expect(listFiles(db, { kind: "folder", id: gwaje.id }, { sort: "name" }).rows.map((r) => r.title)).toEqual(["보고서", "코드.py"]);
    const root = t.sources[0].rootFolderId!;
    expect(listFiles(db, { kind: "folder", id: root }).rows.map((r) => r.title)).toEqual(["맨위"]);
    expect(listFiles(db, { kind: "recent" }).total).toBe(4);
    recomputeCategories(db); // 분류는 워커가 스캔 뒤 정한다
    const cats = categoryCounts(db);
    expect(Object.values(cats).reduce((a, b) => a + b, 0)).toBe(4);
  });

  it("목록 묶기: 문서·노트는 하나씩, 코드·데이터는 폴더로 (문서가 없는 위 폴더까지 올라가 묶는다)", async () => {
    const { db, src } = await setup();
    const dir = db.$client.prepare(`SELECT root_path FROM sources WHERE id = ?`).pluck().get(src.id) as string;
    write(dir, "앱/README.md", "readme");
    write(dir, "앱/Sources/Views/화면.swift", "let a = 1");
    write(dir, "앱/Sources/Models/모델.swift", "let b = 2");
    write(dir, "데이터/x.csv", "a,b\n1,2");
    write(dir, "데이터/y.csv", "a,b\n3,4");
    await runScan(db, src.id, deps());
    recomputeCategories(db);
    const t = folderTree(db);
    const { entries, files } = listEntries(db, { kind: "recent" }, t, { sort: "name" });
    expect(files).toBe(9);
    const groups = entries.filter((e) => e.type === "group");
    expect(groups.map((g) => [g.name, g.count]).sort()).toEqual([
      ["Sources", 2],
      ["데이터", 2],
    ]);
    // 파일 하나뿐인 묶음(과제/코드.py)은 그냥 파일로, 노트는 하나씩
    expect(entries.filter((e) => e.type === "file").map((e) => (e.type === "file" ? e.title : "")).sort()).toEqual(["1주차", "README", "맨위", "보고서", "코드.py"].sort());
    // 폴더 위치는 묶지 않고 그 폴더 파일 그대로
    const data = t.nodes.find((n) => n.name === "데이터")!;
    expect(listEntries(db, { kind: "folder", id: data.id }, t).entries.every((e) => e.type === "file")).toBe(true);
  });

  it("목록 묶기: 코드 폴더 안의 README·이미지는 코드와 함께 묶고, 문서는 어디 있든 하나씩", async () => {
    const { db, src } = await setup();
    const dir = db.$client.prepare(`SELECT root_path FROM sources WHERE id = ?`).pluck().get(src.id) as string;
    write(dir, "웹/a.ts", "export const a = 1");
    write(dir, "웹/b.ts", "export const b = 2");
    write(dir, "웹/README.md", "readme");
    write(dir, "웹/public/img/logo.png", "png");
    write(dir, "웹/docs/발표.pdf", "%PDF-1.4");
    await runScan(db, src.id, deps());
    recomputeCategories(db);
    const t = folderTree(db);
    const { entries } = listEntries(db, { kind: "recent" }, t, { sort: "name" });
    const web = entries.filter((e) => e.type === "group").map((g) => (g.type === "group" ? [g.name, g.count] : []));
    // 웹 아래 docs 에 문서가 있어 웹 바로 든 파일(a·b·README)이 웹으로 묶이고, public 은 따로 (파일 하나라 그냥 파일로)
    expect(web).toEqual([["웹", 3]]);
    const files = entries.flatMap((e) => (e.type === "file" ? [e.title] : []));
    expect(files).toContain("발표.pdf");
    expect(files).not.toContain("README");
    // 폴더 위치에서는 README 가 접힐 파일로 표시된다
    const webNode = t.nodes.find((n) => n.name === "웹")!;
    const inWeb = listEntries(db, { kind: "folder", id: webNode.id }, t).entries;
    expect(inWeb.find((e) => e.type === "file" && e.title === "README")).toMatchObject({ folded: true });
  });

  it("폴더 묶기: 같은 부모 아래 앞말이 같은 폴더가 둘 이상이면 가상 폴더로", () => {
    const n = (id: number, name: string, parentId: number | null, total = 1): TreeNode => ({ id, sourceId: 1, name, parentId, direct: total, total });
    const nodes = [n(1, "교과／비교과", null, 0), n(2, "RISE 3D Printing  교육", 1), n(3, "RISE 관광콘텐츠 개발 프로젝트", 1, 2), n(4, "해사랑", 1), n(5, "다른곳", null, 0), n(6, "Rise", 5)];
    const out = applyFolderGroups(nodes, { rise: "RISE 사업단" });
    const g = out.find((x) => x.virtual)!;
    expect(g).toMatchObject({ id: -2, name: "RISE 사업단", parentId: 1, total: 3 });
    expect(out.filter((x) => x.parentId === g.id).map((x) => x.name)).toEqual(["RISE 3D Printing  교육", "RISE 관광콘텐츠 개발 프로젝트"]);
    expect(out.find((x) => x.id === 4)!.parentId).toBe(1);
    // 혼자인 폴더는 묶지 않는다
    expect(out.find((x) => x.id === 6)!.parentId).toBe(5);
    expect(out.filter((x) => x.virtual)).toHaveLength(1);
    // 원래 목록은 그대로
    expect(nodes.find((x) => x.id === 2)!.parentId).toBe(1);
  });

  it("폴더 묶기: 같은 폴더 안의 앞말 같은 파일(Notion 페이지·노트)도 함께 옮기고, 실제 폴더 목록에서는 뺀다", async () => {
    const { db, src } = await setup();
    const dir = db.$client.prepare(`SELECT root_path FROM sources WHERE id = ?`).pluck().get(src.id) as string;
    write(dir, "비교과/RISE 3D Printing 교육.md", "a");
    write(dir, "비교과/RISE 관광콘텐츠 개발 프로젝트.md", "b");
    write(dir, "비교과/RISE 인사이트/카드.md", "c");
    write(dir, "비교과/해사랑.md", "d");
    await runScan(db, src.id, deps());
    const t = folderTree(db, { RISE: "RISE 사업단" });
    const g = t.nodes.find((n) => n.virtual)!;
    const parent = t.nodes.find((n) => n.name === "비교과")!;
    expect(g).toMatchObject({ name: "RISE 사업단", parentId: parent.id, direct: 2, total: 3 });
    expect(t.nodes.find((n) => n.name === "RISE 인사이트")!.parentId).toBe(g.id);
    const inGroup = listFiles(db, { kind: "folder", id: g.id, only: g.items }, { sort: "name" }).rows.map((r) => r.title);
    expect(inGroup).toEqual(["RISE 3D Printing 교육", "RISE 관광콘텐츠 개발 프로젝트"]);
    const inParent = listFiles(db, { kind: "folder", id: parent.id, hide: g.items }).rows.map((r) => r.title);
    expect(inParent).toEqual(["해사랑"]);
    // 규칙이 없으면 묶지 않는다
    expect(folderTree(db).nodes.some((n) => n.virtual)).toBe(false);
  });
});
