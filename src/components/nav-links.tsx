"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * 상단 글자 메뉴: 작은 대문자·넓은 자간. 둥근 유리 판 안에 메뉴를 넣고, 지금 있는 페이지만 유리 버튼으로 떠 보이게 (iOS 세그먼트처럼).
 * 글자색은 메뉴 줄에서 물려받는다. 첫 화면 사진 위(메뉴 줄 data-over=true, 흰 글씨)에서는 흰 빛 유리로 바꿔 글자가 묻히지 않게 한다.
 */
export function NavLinks({ items }: { items: { href: string; label: string; title?: string }[] }) {
  const pathname = usePathname();
  return (
    // 휴대폰에서는 줄 전체 폭에 고르게 펼치고, 모자라면 옆으로 밀 수 있게(스크롤바는 숨김)
    <nav className="glass flex w-full gap-0.5 overflow-x-auto overflow-y-hidden rounded-full border p-1 text-[10px] font-normal uppercase tracking-[0.12em] sm:text-[11px] sm:tracking-[0.2em] whitespace-nowrap [scrollbar-width:none] in-data-[over=true]:border-white/25 in-data-[over=true]:bg-white/10 in-data-[over=true]:shadow-none sm:w-auto sm:overflow-visible [&::-webkit-scrollbar]:hidden">
      {items.map((n) => {
        const active = pathname === n.href || pathname.startsWith(n.href + "/");
        return (
          <Link
            key={n.href}
            href={n.href}
            title={n.title}
            aria-current={active ? "page" : undefined}
            className={`flex-1 rounded-full border px-1.5 py-1.5 text-center sm:px-3 transition-[opacity,background-color] sm:flex-none ${
              active
                ? "glass-btn font-medium in-data-[over=true]:border-white/40 in-data-[over=true]:bg-white/25"
                : "border-transparent opacity-65 hover:bg-[var(--glass-btn)] hover:opacity-100 in-data-[over=true]:hover:bg-white/15"
            }`}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
