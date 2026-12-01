import { redirect } from "next/navigation";

/** 외부 전송 내역은 설정으로 옮겼다 (예전 주소로 들어와도 열리게) */
export default function OldExternalLogPage() {
  redirect("/settings/external-log");
}
