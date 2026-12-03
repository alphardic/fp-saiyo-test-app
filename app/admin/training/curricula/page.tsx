import { redirect } from "next/navigation";

/** カリキュラムの管理は社員用ポータルの /training/portal/program に一本化した(古いリンクのための転送) */
export default function OldAdminCurriculaPage() {
  redirect("/training/portal/program");
}
