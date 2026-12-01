"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

/**
 * 상단 글자 메뉴: 작은 대문자·넓은 자간. 둥근 유리 판 안에 메뉴를 넣고, 지금 있는 페이지 아래에 유리 알약 하나가 깔린다 (iOS 세그먼트처럼).
 * 다른 메뉴를 누르면 알약이 그 자리로 미끄러져 간다. 페이지가 다 열리기 전에 먼저 움직여서 누른 느낌이 바로 온다.
 * 글자색은 메뉴 줄에서 물려받는다. 첫 화면 사진 위(메뉴 줄 data-over=true, 흰 글씨)에서는 흰 빛 유리로 바꿔 글자가 묻히지 않게 한다.
 */
export function NavLinks({ items }: { items: { href: string; label: string; title?: string }[] }) {
  const pathname = usePathname();
  // 누른 메뉴 (주소가 바뀌면 다시 주소를 따른다)
  const [clicked, setClicked] = useState<{ href: string; from: string } | null>(null);
  const target = clicked && clicked.from === pathname ? clicked.href : (items.find((n) => isActive(pathname, n.href))?.href ?? null);

  const nav = useRef<HTMLElement>(null);
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const [pill, setPill] = useState<{ left: number; width: number; visible: boolean; animate: boolean }>({ left: 0, width: 0, visible: false, animate: false });

  const measure = useCallback(
    (animate: boolean) => {
      const el = target ? links.current.get(target) : null;
      if (!el) return setPill((p) => ({ ...p, visible: false, animate: false }));
      // 처음 자리 잡을 때와 숨어 있다 나타날 때는 미끄러지지 않고 그 자리에 바로 놓는다
      setPill((p) => ({ left: el.offsetLeft, width: el.offsetWidth, visible: true, animate: animate && p.visible }));
    },
    [target],
  );
  const latest = useRef(measure);
  useLayoutEffect(() => {
    latest.current = measure;
    measure(true);
  }, [measure]);

  // 글꼴이 늦게 들어오거나 화면 폭이 바뀌어 글자 폭이 달라지면 다시 잰다 (이때는 미끄러지지 않게).
  // 폭이 그대로면 건드리지 않는다: 관찰을 시작할 때 한 번 오는 알림이 움직이는 중인 알약을 멈추지 않게
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    let width = el.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      latest.current(false);
    });
    ro.observe(el);
    document.fonts?.ready.then(() => latest.current(false));
    return () => ro.disconnect();
  }, []);

  // 좁은 화면에서 메뉴 줄이 옆으로 밀릴 때, 고른 메뉴가 보이게 (메뉴 줄만 옆으로, 페이지는 그대로)
  useEffect(() => {
    const box = nav.current;
    const el = target ? links.current.get(target) : null;
    if (!box || !el || box.scrollWidth <= box.clientWidth) return;
    if (el.offsetLeft < box.scrollLeft || el.offsetLeft + el.offsetWidth > box.scrollLeft + box.clientWidth)
      box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
  }, [target]);

  return (
    // 휴대폰에서는 줄 전체 폭에 고르게 펼치고, 모자라면 옆으로 밀 수 있게(스크롤바는 숨김)
    <nav
      ref={nav}
      className="glass relative flex w-full gap-0.5 overflow-x-auto overflow-y-hidden rounded-full border p-1 text-[10px] font-normal uppercase tracking-[0.12em] sm:text-[11px] sm:tracking-[0.2em] whitespace-nowrap [scrollbar-width:none] in-data-[over=true]:border-white/25 in-data-[over=true]:bg-white/10 in-data-[over=true]:shadow-none sm:w-auto sm:overflow-visible [&::-webkit-scrollbar]:hidden"
    >
      {/* 움직이는 유리 알약. 살짝 튕기듯 멈추게(오버슈트), 동작 줄이기 설정이면 바로 이동 */}
      <span
        aria-hidden
        className={`glass-btn pointer-events-none absolute inset-y-1 left-0 rounded-full border in-data-[over=true]:border-white/40 in-data-[over=true]:bg-white/25 ${pill.animate ? "transition-[transform,width,opacity] duration-500 ease-[cubic-bezier(0.34,1.36,0.64,1)] motion-reduce:transition-none" : ""}`}
        style={{ width: pill.width, transform: `translateX(${pill.left}px)`, opacity: pill.visible ? 1 : 0 }}
      />
      {items.map((n) => {
        const current = isActive(pathname, n.href);
        const on = target === n.href;
        return (
          <Link
            key={n.href}
            ref={(el) => {
              if (el) links.current.set(n.href, el);
              else links.current.delete(n.href);
            }}
            href={n.href}
            title={n.title}
            aria-current={current ? "page" : undefined}
            onClick={(e) => {
              // 새 탭으로 여는 클릭은 이 화면에서 이동하지 않으므로 알약도 그대로
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              setClicked({ href: n.href, from: pathname });
            }}
            className={`relative z-10 flex-1 rounded-full px-1.5 py-1.5 text-center transition-opacity duration-300 sm:flex-none sm:px-3 ${
              on ? "font-medium opacity-100" : "opacity-65 hover:opacity-100"
            }`}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
