import { describe, expect, it } from "vitest";
import { obsidianUrl, originalLink } from "@/server/items/original";

const VAULT = "/Users/x/Library/Mobile Documents/iCloud~md~obsidian/Documents";
const base = { id: 7, path: "/Users/x/Documents/a.txt", ext: "txt", state: "indexed", url: null, sourceKind: "icloud", sourceStatus: "ok" };

describe("원본 바로 열기 링크", () => {
  it("웹 원본은 그 주소를 새 탭으로", () => {
    expect(originalLink({ ...base, sourceKind: "notion", url: "https://www.notion.so/abc" }, VAULT)).toEqual({ href: "https://www.notion.so/abc", label: "Notion", newTab: true });
    expect(originalLink({ ...base, sourceKind: "gdrive", url: "https://docs.google.com/d/1" }, VAULT)?.label).toBe("Google");
  });

  it("https 가 아닌 주소는 쓰지 않는다", () => {
    expect(originalLink({ ...base, sourceKind: "notion", url: "javascript:alert(1)" }, VAULT)).toBeNull();
  });

  it("Obsidian 볼트 안의 노트는 Obsidian 앱으로 (NFC, .md 빼고)", () => {
    const nfd = `${VAULT}/1. Projects/${"한글".normalize("NFD")}.md`;
    const l = originalLink({ ...base, path: nfd, ext: "md", sourceKind: "obsidian" }, VAULT);
    expect(l).toEqual({ href: obsidianUrl(nfd, VAULT), label: "Obsidian", newTab: false });
    expect(l!.href).toContain(encodeURIComponent("1. Projects/" + "한글".normalize("NFC")));
    expect(l!.href).not.toContain(".md");
  });

  it("PDF·사진은 허브가 보내는 원본 파일로, 그 밖의 파일은 없음", () => {
    expect(originalLink({ ...base, ext: "pdf" }, VAULT)).toEqual({ href: "/api/items/7/file", label: "원본", newTab: true });
    expect(originalLink(base, VAULT)).toBeNull();
  });

  it("지워졌거나 소스가 꺼진 항목은 링크 없음", () => {
    expect(originalLink({ ...base, ext: "pdf", state: "deleted" }, VAULT)).toBeNull();
    expect(originalLink({ ...base, ext: "pdf", sourceStatus: "offline" }, VAULT)).toBeNull();
    expect(originalLink({ ...base, state: "deleted", url: "https://www.notion.so/abc" }, VAULT)).toBeNull();
  });
});
