"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { OpenOriginal } from "@/components/hub-ui";
import { Button } from "@/components/ui/button";
import type { OriginalLink } from "@/server/items/original";
import { deleteThreadAction } from "./actions";

type Provider = "local" | "claude" | "openai";
export type ProviderInfo = { id: Provider; label: string; model: string; ready: boolean; note: string };
type Citation = { n: number; itemId: number; title: string; path: string; quote: string; cited: boolean; open?: OriginalLink | null };
type Msg = {
  id: number;
  role: "user" | "assistant";
  content: string;
  provider: string | null;
  model: string | null;
  localOnly: boolean;
  insufficient: boolean;
  excludedCount: number;
  error: string | null;
  citations: Citation[];
};
type Scope = { kind: "all" } | { kind: "project"; projectId: number } | { kind: "items"; itemIds: number[] };

const PROVIDER_LABEL: Record<string, string> = { local: "로컬 AI", claude: "Claude", openai: "ChatGPT" };

/** 답변 본문: [1] 같은 출처 번호를 누를 수 있는 작은 칩으로 */
function Answer({ text, citations }: { text: string; citations: Citation[] }) {
  const byN = new Map(citations.map((c) => [c.n, c]));
  const md = text.replace(/\[(\d+(?:\s*[,，]\s*\d+)*)\]/g, (_, g: string) =>
    g
      .split(/[,，]/)
      .map((x) => `[${x.trim()}](#cite-${x.trim()})`)
      .join(""),
  );
  return (
    <div className="prose-hub text-sm [&_p]:my-1.5">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            const m = href?.match(/^#cite-(\d+)$/);
            if (!m) return href?.startsWith("/") ? <Link href={href}>{children}</Link> : <a href={href} target="_blank" rel="noreferrer">{children}</a>;
            const c = byN.get(Number(m[1]));
            return (
              <Link
                href={c ? `/items/${c.itemId}` : "#"}
                title={c ? `${c.title} — ${c.path}` : "출처 없음"}
                className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary/15 px-1 align-super text-[10px] font-semibold text-primary no-underline"
              >
                {m[1]}
              </Link>
            );
          },
        }}
      >
        {md}
      </Markdown>
    </div>
  );
}

function Sources({ citations, pending }: { citations: Citation[]; pending?: boolean }) {
  if (!citations.length) return null;
  if (pending) return <p className="mt-2 text-xs text-muted-foreground">자료 {citations.length}개: {citations.map((c) => c.title).join(", ")}</p>;
  const sorted = [...citations].sort((a, b) => Number(b.cited) - Number(a.cited) || a.n - b.n);
  const cited = sorted.filter((c) => c.cited);
  return (
    <>
      {/* 인용된 근거 문서: 펼치지 않아도 바로 이동 (제목 → 허브 상세, 오른쪽 버튼 → 원본) */}
      {cited.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-[var(--glass-edge)] pt-3 text-xs">
          {cited.map((c) => (
            <li key={c.n} className="flex items-center gap-2">
              <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1 text-[10px] font-semibold text-primary">{c.n}</span>
              <Link href={`/items/${c.itemId}`} title={c.path} className="min-w-0 truncate font-medium hover:underline">
                {c.title}
              </Link>
              {c.open && <OpenOriginal link={c.open} className="ml-auto" />}
            </li>
          ))}
        </ul>
      )}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted-foreground">
          출처 {cited.length}개 인용 · 자료 {citations.length}개 (답할 때의 원문 보기)
        </summary>
        <ul className="mt-2 space-y-2">
          {sorted.map((c) => (
            <li key={c.n} className={`rounded-item border border-[var(--glass-edge)] bg-[var(--glass-btn)] p-3 ${c.cited ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-primary/15 px-1.5 font-semibold text-primary">{c.n}</span>
                <Link href={`/items/${c.itemId}`} className="min-w-0 truncate font-medium hover:underline">
                  {c.title}
                </Link>
                {c.open && <OpenOriginal link={c.open} />}
                {!c.cited && <span className="text-muted-foreground">(인용 안 됨)</span>}
                <span className="w-full truncate text-muted-foreground">{c.path}</span>
              </div>
              <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap text-muted-foreground">{c.quote}</p>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

/** 말풍선 하나. 내 말은 오른쪽 짙은 풍선, AI 답은 왼쪽 유리 풍선(위에 보낸 이 이름, 옆에 동그란 AI 표시) */
function MessageView({ m, typing }: { m: Msg; typing?: string }) {
  if (m.role === "user")
    return (
      <div className="flex justify-end pr-2.5">
        <div className="bubble bubble-me max-w-[80%] whitespace-pre-wrap px-4 py-2.5 text-sm">{m.content}</div>
      </div>
    );
  return (
    <div className="flex items-end gap-2">
      <span aria-hidden className="glass-btn flex size-7 shrink-0 items-center justify-center rounded-full border">
        <Sparkles className="size-3.5" />
      </span>
      <div className="min-w-0 max-w-[88%] pl-2.5">
        <div className="mb-1 flex flex-wrap items-center gap-2 px-1 text-xs text-muted-foreground">
          <span>
            {PROVIDER_LABEL[m.provider ?? ""] ?? m.provider} {m.model && <span className="opacity-70">· {m.model}</span>}
          </span>
          {m.localOnly && <span title="외부 전송 금지 자료를 썼습니다. 이 답은 Claude·ChatGPT 로 보내지 않습니다.">🔒 로컬 전용</span>}
          {m.excludedCount > 0 && <span>🔒 외부 금지 자료 {m.excludedCount}개 빼고 보냄</span>}
        </div>
        <div className="bubble bubble-ai px-4 py-3">
          {m.content && <Answer text={m.content} citations={m.citations} />}
          {/* 답이 오기 전: 점 세 개가 통통 튀는 '쓰는 중' 표시 */}
          {!m.content && !m.error && typing && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <span aria-hidden className="flex gap-1">
                {[0, 150, 300].map((d) => (
                  <span key={d} className="size-1.5 animate-bounce rounded-full bg-current motion-reduce:animate-none" style={{ animationDelay: `${d}ms` }} />
                ))}
              </span>
              {typing}
            </p>
          )}
          {m.error && <p className="text-sm text-destructive">{m.error}</p>}
          <Sources citations={m.citations} pending={m.id === 0} />
        </div>
      </div>
    </div>
  );
}

export function ChatClient({
  thread,
  scope: initialScope,
  scopeLabel,
  projects,
  providers,
  quickActions,
  history,
}: {
  thread: { id: number; title: string; messages: Msg[] } | null;
  scope: Scope;
  scopeLabel: { label: string; items?: { id: number; title: string }[] };
  projects: { id: number; name: string }[];
  providers: ProviderInfo[];
  quickActions: { id: string; label: string }[];
  /** 대화 목록 (좁은 화면에서 이 안에 보여 준다) */
  history: React.ReactNode;
}) {
  const router = useRouter();
  const [scope, setScope] = useState<Scope>(initialScope);
  const [provider, setProvider] = useState<Provider>(() => providers.find((x) => x.ready)?.id ?? "local");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ question: string; msg: Msg } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // 맨 아래를 보고 있을 때만 새 글을 따라 내려간다 (위로 올려 읽는 중이면 그대로 둔다). 새 대화 화면은 위(대화 목록)부터 보이게
  const stick = useRef(!!thread);

  useEffect(() => {
    try {
      const p = localStorage.getItem("hub.chat.provider") as Provider | null;
      // 브라우저에 기억한 선택은 화면이 뜬 뒤에만 읽을 수 있다 (서버 렌더링과 맞추기 위해)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (p && providers.some((x) => x.id === p && x.ready)) setProvider(p);
    } catch {}
  }, [providers]);
  useEffect(() => {
    const on = () => {
      const el = document.documentElement;
      stick.current = el.scrollHeight - (window.scrollY + window.innerHeight) < 160;
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  // 질문 칸은 한 줄로 시작해 글이 길어지면 늘어난다 (최대 12rem, 넘으면 안에서 스크롤)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 192)}px`;
  }, [q]);
  // 대화를 열 때·답이 써지는 동안: 최근 말풍선과 아래 질문 칸이 보이게
  const count = thread?.messages.length ?? 0;
  useEffect(() => {
    if (stick.current) end.current?.scrollIntoView({ block: "end" });
  }, [pending, count]);

  // 로컬 모델 미리 불러오기
  useEffect(() => {
    if (provider === "local" && providers.find((p) => p.id === "local")?.ready) void fetch("/api/chat/warm", { method: "POST" }).catch(() => {});
  }, [provider, providers]);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, [busy]);

  const choose = (p: Provider) => {
    setProvider(p);
    try {
      localStorage.setItem("hub.chat.provider", p);
    } catch {}
  };

  async function send(question: string, action?: string) {
    if (busy || (!question.trim() && !action)) return;
    setBusy(true);
    setSlow(false);
    const shown = question.trim() || quickActions.find((a) => a.id === action)?.label || "";
    const msg: Msg = { id: 0, role: "assistant", content: "", provider, model: null, localOnly: false, insufficient: false, excludedCount: 0, error: null, citations: [] };
    stick.current = true;
    setPending({ question: shown, msg });
    setQ("");
    const ctrl = new AbortController();
    abort.current = ctrl;
    let threadId = thread?.id;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadId, scope, question, provider, action }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).message ?? `오류 ${res.status}`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === "start") {
            threadId = e.threadId;
            msg.localOnly = e.localOnly;
            msg.excludedCount = e.excluded;
            msg.citations = e.contexts.map((c: Citation) => ({ ...c, quote: "", cited: true }));
          } else if (e.type === "delta") msg.content += e.text;
          else if (e.type === "error") msg.error = e.message;
          setPending({ question: shown, msg: { ...msg } });
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") msg.error = (e as Error).message;
      setPending({ question: shown, msg: { ...msg } });
    } finally {
      setBusy(false);
      abort.current = null;
    }
    if (threadId && threadId !== thread?.id) router.push(`/chat?t=${threadId}`);
    else router.refresh();
    setPending(null);
  }

  const cur = providers.find((p) => p.id === provider);
  const shownActions = quickActions.filter((a) => (a.id === "status" ? scope.kind === "project" : scope.kind !== "all"));
  const typing = pending?.msg.citations.length
    ? `자료 ${pending.msg.citations.length}개를 읽고 답을 쓰는 중…${slow && provider === "local" ? " (모델을 처음 불러올 때는 1분 정도 걸립니다)" : ""}`
    : "자료를 찾는 중…";
  return (
    <div className="flex min-h-[calc(100dvh-14rem)] flex-col gap-4">
      {/* 좁은 화면: 대화 목록을 맨 위에 */}
      <div className="lg:hidden">{history}</div>

      {thread && (
        <div className="flex items-center gap-3 px-1">
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium" title={thread.title}>
            {thread.title}
          </h1>
          <form action={deleteThreadAction.bind(null, thread.id)}>
            <button className="text-xs text-muted-foreground hover:text-destructive" onClick={(e) => !confirm("이 대화를 지울까요? (허브의 대화 기록만 지워집니다)") && e.preventDefault()}>
              대화 지우기
            </button>
          </form>
        </div>
      )}

      {/* 말풍선 */}
      <div className="flex flex-1 flex-col gap-4">
        {!thread && !pending && (
          <MessageView
            m={{
              id: -2,
              role: "assistant",
              content:
                "허브에 있는 내 자료를 찾아 근거로 답합니다. 답마다 출처 번호가 붙고, 답할 때 쓴 원문도 함께 저장됩니다.\n\n" +
                (providers.length === 1
                  ? "지금은 로컬 전용 모드입니다. 모든 질문과 자료는 이 Mac 안에서만 처리되고 외부로 나가지 않습니다."
                  : "Claude·ChatGPT 를 고르면 🔒 외부 전송 금지 자료는 서버가 빼고 보내며, 보낸 내용은 설정의 [외부 전송 내역](/settings/external-log)에 남습니다."),
              provider: "허브",
              model: null,
              localOnly: false,
              insufficient: false,
              excludedCount: 0,
              error: null,
              citations: [],
            }}
          />
        )}
        {thread?.messages.map((m) => (
          <MessageView key={m.id} m={m} />
        ))}
        {pending && (
          <>
            <MessageView m={{ id: -1, role: "user", content: pending.question, provider: null, model: null, localOnly: false, insufficient: false, excludedCount: 0, error: null, citations: [] }} />
            <MessageView m={pending.msg} typing={busy ? typing : undefined} />
          </>
        )}
      </div>

      {/* 질문 칸: 화면 아래에 붙어 있다 (범위·AI 고르기·빠른 질문·입력) */}
      <div className="glass glass-float sticky bottom-3 z-20 space-y-2.5 rounded-panel border p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          {thread ? (
            <span className="glass-btn max-w-full truncate rounded-full border px-3 py-1" title="이 대화의 범위">
              {scopeLabel.label}
            </span>
          ) : (
            <select
              aria-label="범위"
              className="glass-btn h-8 w-auto max-w-[min(100%,16rem)] min-w-0 truncate rounded-full px-3"
              value={scope.kind === "project" ? `p${scope.projectId}` : scope.kind}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "all") setScope({ kind: "all" });
                else if (v === "items") setScope(initialScope);
                else setScope({ kind: "project", projectId: Number(v.slice(1)) });
              }}
            >
              <option value="all">허브 전체</option>
              {initialScope.kind === "items" && <option value="items">{scopeLabel.label}</option>}
              {projects.map((p) => (
                <option key={p.id} value={`p${p.id}`}>
                  프로젝트: {p.name}
                </option>
              ))}
            </select>
          )}
          <span aria-hidden className="mx-1 h-4 w-px bg-border" />
          {providers.map((p) => (
            // 마우스를 올리면(키보드로 고르면) 오른쪽으로 모델 이름이 스르르 펼쳐진다
            <button
              key={p.id}
              type="button"
              disabled={!p.ready}
              onClick={() => choose(p.id)}
              title={p.note}
              aria-label={p.model ? `${p.label} (${p.model})` : p.label}
              className={`group/prov inline-flex items-center rounded-full border px-3 py-1 ${provider === p.id ? "glass-btn-primary" : "glass-btn"} disabled:cursor-not-allowed disabled:opacity-40`}
            >
              {p.label}
              {p.model && (
                <span
                  aria-hidden
                  className="max-w-0 overflow-hidden whitespace-nowrap text-xs opacity-0 transition-[max-width,opacity,margin] duration-300 ease-out group-hover/prov:ml-1.5 group-hover/prov:max-w-56 group-hover/prov:opacity-70 group-focus-visible/prov:ml-1.5 group-focus-visible/prov:max-w-56 group-focus-visible/prov:opacity-70 motion-reduce:transition-none"
                >
                  {p.model}
                </span>
              )}
            </button>
          ))}
          <span className="hidden text-xs text-muted-foreground sm:inline">{cur?.note}</span>
        </div>
        {scope.kind === "items" && (scopeLabel.items?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-1">
            {scopeLabel.items?.map((it) => (
              <Link key={it.id} href={`/items/${it.id}`} className="glass-btn max-w-48 truncate rounded-full border px-2.5 py-0.5 text-xs">
                {it.title}
              </Link>
            ))}
          </div>
        )}
        {/* 빠른 질문: 요약(문서·프로젝트 범위), 프로젝트 현황(프로젝트 범위). 허브 전체에서는 없음 */}
        {shownActions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {shownActions.map((a) => (
              <Button key={a.id} type="button" size="sm" variant="outline" className="rounded-full px-3" disabled={busy || !cur?.ready} onClick={() => send("", a.id)}>
                {a.label}
              </Button>
            ))}
          </div>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(q);
          }}
        >
          <textarea
            ref={box}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(q);
              }
            }}
            rows={1}
            placeholder="질문을 입력하세요"
            title="Enter 보내기 · Shift+Enter 줄바꿈"
            className="min-h-11 flex-1 resize-none rounded-panel border border-[var(--glass-edge)] bg-[var(--glass-btn)] px-4 py-2.5 text-sm shadow-[inset_0_1px_2px_oklch(0_0_0/0.06)] outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          {busy ? (
            <Button type="button" variant="outline" className="h-11 rounded-full px-5" onClick={() => abort.current?.abort()}>
              멈춤
            </Button>
          ) : (
            <Button type="submit" className="h-11 rounded-full px-5" disabled={!q.trim() || !cur?.ready}>
              보내기
            </Button>
          )}
        </form>
      </div>
      <div ref={end} className="scroll-mb-3" />
    </div>
  );
}
