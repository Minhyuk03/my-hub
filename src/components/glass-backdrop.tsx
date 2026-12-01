"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";

/**
 * 글래스모피즘 바탕: 첫 화면 배경 사진을 모든 화면 뒤에 크게 흐려서 고정으로 깐다.
 * 사진을 미리 흐려 두었으니 그 위의 반투명 판(--card 등)은 따로 블러를 걸지 않아도 젖빛 유리처럼 보인다.
 * 그래서 실시간 블러(backdrop-filter)는 다른 내용 위에 겹치는 메뉴 줄·팝업에만 쓴다 (휴대폰 스크롤 성능).
 * 첫 화면(/)은 자기 사진 칸이 있어 그리지 않는다. 사진이 없거나 못 불러오면 은은한 색 그라데이션.
 */
export function GlassBackdrop({ src, position }: { src: string; position?: string }) {
  const home = usePathname() === "/";
  const [failed, setFailed] = useState(false);
  if (home) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[var(--page)]">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- 허브 파일 주소라 next/image 최적화를 쓰지 않는다
        <img
          src={src}
          alt=""
          decoding="async"
          className="size-full scale-125 object-cover blur-3xl saturate-150"
          style={position ? { objectPosition: position } : undefined}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="glass-fallback size-full" />
      )}
      {/* 글자가 잘 읽히게 밝은 화면은 희게, 어두운 화면은 검게 한 겹 */}
      <div className="absolute inset-0 bg-white/45 dark:bg-black/55" />
    </div>
  );
}
