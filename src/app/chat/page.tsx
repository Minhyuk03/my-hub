import Link from "next/link";
import { connection } from "next/server";
import { hasModel, Ollama, realOllama } from "@/server/ai/ollama";
import { hasKey } from "@/server/chat/llm";
import { getThread, listThreads, scopeLabel } from "@/server/chat/queries";
import { QUICK_ACTIONS } from "@/server/chat/service";
import { getDb } from "@/server/db";
import type { ChatScope } from "@/server/db/schema";
import { projectList } from "@/server/projects";
import { getSettings } from "@/server/settings";
import { relTime } from "@/lib/format";
import { ChatClient, type ProviderInfo } from "./chat-client";

/** 펼치지 않아도 보이는 최근 대화 수 */
const RECENT_THREADS = 5;

export default async function ChatPage({ searchParams }: PageProps<"/chat">) {
  await connection();
  const sp = await searchParams;
  const db = getDb();
  const s = getSettings(db);
  const threads = listThreads(db);
  const tid = typeof sp.t === "string" ? Number(sp.t) : 0;
  const thread = tid ? getThread(db, tid) : null;

  let scope: ChatScope = { kind: "all" };
  if (thread) scope = thread.scope;
  else if (typeof sp.project === "string" && Number(sp.project)) scope = { kind: "project", projectId: Number(sp.project) };
  else if (typeof sp.items === "string") {
    const ids = sp.items.split(",").map(Number).filter((n) => n > 0).slice(0, 20);
    if (ids.length) scope = { kind: "items", itemIds: ids };
  }
  const label = scopeLabel(db, scope);

  let localReady = false;
  try {
    localReady = hasModel(await new Ollama(realOllama()).models(), s.chatLocalModel);
  } catch {}
  const all: ProviderInfo[] = [
    { id: "local", label: "로컬 AI", model: s.chatLocalModel, ready: localReady, note: localReady ? "이 Mac 안에서만 처리" : "Ollama 꺼짐 또는 모델 없음 (외장 디스크 확인)" },
    { id: "claude", label: "Claude", model: s.chatClaudeModel, ready: hasKey(process.env, "claude"), note: hasKey(process.env, "claude") ? "외부 전송 · 금지 자료 제외" : "API 키 없음 (.env.local)" },
    {
      id: "openai",
      label: "ChatGPT",
      model: s.chatOpenAiModel,
      ready: hasKey(process.env, "openai") && !!s.chatOpenAiModel,
      note: !hasKey(process.env, "openai") ? "API 키 없음 (.env.local)" : !s.chatOpenAiModel ? "설정에서 모델 이름을 정하세요" : "외부 전송 · 금지 자료 제외",
    },
  ];
  const providers = s.externalAiEnabled ? all : all.filter((p) => p.id === "local");

  // 대화 목록 (넓은 화면은 왼쪽, 좁은 화면은 대화 위)
  const row = (t: (typeof threads)[number]) => (
    <li key={t.id}>
      <Link href={`/chat?t=${t.id}`} className={`flex items-baseline gap-2 rounded-item border px-3 py-2 ${t.id === tid ? "glass-btn font-medium" : "border-transparent hover:bg-[var(--glass-btn)]"}`} title={t.title}>
        <span className="min-w-0 flex-1 truncate">{t.title}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{relTime(t.updatedAt)}</span>
      </Link>
    </li>
  );
  const recent = threads.slice(0, RECENT_THREADS);
  const older = threads.slice(RECENT_THREADS);
  const head = (
    <div className="flex items-center justify-between">
      <h2 className="text-sm font-semibold">최근 대화</h2>
      <Link href="/chat" className="text-sm text-primary hover:underline">
        + 새 대화
      </Link>
    </div>
  );
  const empty = threads.length === 0 && <li className="px-3 text-muted-foreground">아직 대화가 없습니다.</li>;
  // 좁은 화면: 대화 위에 최근 5개, 나머지는 펼쳐서
  const history = (
    <div className="glass space-y-2 rounded-panel border p-4">
      {head}
      <ul className="space-y-0.5 text-sm">
        {empty}
        {recent.map(row)}
      </ul>
      {older.length > 0 && (
        <details open={older.some((t) => t.id === tid)} className="group text-sm">
          <summary className="cursor-pointer list-none px-3 text-muted-foreground hover:text-foreground">
            <span className="group-open:hidden">이전 대화 {older.length}개 펼치기 ▾</span>
            <span className="hidden group-open:inline">이전 대화 접기 ▴</span>
          </summary>
          <ul className="mt-1 max-h-[50vh] space-y-0.5 overflow-y-auto">{older.map(row)}</ul>
        </details>
      )}
    </div>
  );
  // 넓은 화면: 왼쪽 판을 질문 칸 아래 끝까지 늘리고, 대화 전부를 그 안에서 굴려 본다
  const sideHistory = (
    <div className="glass flex h-full flex-col gap-2 rounded-panel border p-4">
      {head}
      <ul className="-mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1 text-sm [scrollbar-width:thin]">
        {empty}
        {threads.map(row)}
      </ul>
    </div>
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      {/* 위는 메뉴 아래(top-20), 아래는 질문 칸과 같은 자리(bottom-3)에서 끝난다 */}
      <aside className="hidden lg:sticky lg:top-20 lg:block lg:h-[calc(100dvh-5.75rem)] lg:self-start">{sideHistory}</aside>
      <ChatClient
        history={history}
        key={thread?.id ?? `new-${JSON.stringify(scope)}`}
        thread={thread ? { id: thread.id, title: thread.title, messages: thread.messages } : null}
        scope={scope}
        scopeLabel={label}
        projects={projectList(db).map((p) => ({ id: p.id, name: p.name }))}
        providers={providers}
        quickActions={Object.entries(QUICK_ACTIONS).map(([id, a]) => ({ id, label: a.label }))}
      />
    </div>
  );
}
