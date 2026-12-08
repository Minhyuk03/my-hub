import path from "node:path";
import { PATHS } from "@/lib/config";
import { MIME } from "./access";

/** 원본을 바로 여는 링크. newTab: 웹 주소·파일은 새 탭, 앱 주소(obsidian://)는 같은 탭 */
export type OriginalLink = { href: string; label: string; newTab: boolean };

export type OriginalInput = {
  id: number;
  path: string;
  ext: string;
  state: string;
  url?: string | null;
  sourceKind: string;
  sourceStatus: string;
};

/** Obsidian 볼트 안의 노트면 Obsidian 앱으로 여는 주소 */
export function obsidianUrl(p: string, root: string = PATHS.obsidianVault): string | null {
  if (!p.startsWith(root + "/")) return null;
  const rel = p
    .slice(root.length + 1)
    .normalize("NFC")
    .replace(/\.md$/i, "");
  return `obsidian://open?vault=${encodeURIComponent(path.basename(root))}&file=${encodeURIComponent(rel)}`;
}

/** 원본 웹 주소의 서비스 이름 */
export function webName(url: string): string {
  const host = new URL(url).hostname;
  return /notion/.test(host) ? "Notion" : /github/.test(host) ? "GitHub" : /figma/.test(host) ? "Figma" : /claude\.ai/.test(host) ? "claude.ai" : /chatgpt|openai/.test(host) ? "ChatGPT" : "Google";
}

/**
 * 검색 결과·AI 근거 문서에서 원본으로 바로 가는 링크.
 * 웹 원본(Notion·Google 등) → 그 주소, Obsidian 노트 → Obsidian 앱, PDF·사진·영상 → 허브가 보내는 원본 파일.
 * 그 밖의 파일은 null (허브 상세 페이지의 미리보기가 원본 보기 역할).
 */
export function originalLink(i: OriginalInput, vaultRoot: string = PATHS.obsidianVault): OriginalLink | null {
  if (i.state === "deleted") return null;
  if (i.url?.startsWith("https://")) return { href: i.url, label: webName(i.url), newTab: true };
  const obsidian = obsidianUrl(i.path, vaultRoot);
  if (obsidian) return { href: obsidian, label: "Obsidian", newTab: false };
  if (i.sourceStatus === "offline" || ["notion", "github", "figma"].includes(i.sourceKind) || i.path.startsWith("chat:")) return null;
  // 글 파일(md·txt)은 허브 상세 페이지 미리보기가 더 읽기 좋으므로 링크를 따로 두지 않는다
  if (MIME[i.ext] && !MIME[i.ext].startsWith("text/")) return { href: `/api/items/${i.id}/file`, label: "원본", newTab: true };
  return null;
}
