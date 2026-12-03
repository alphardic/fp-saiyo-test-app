import { redirect } from "next/navigation";

/** カリキュラムは /training/portal/program に一本化した(古いリンクのための転送) */
export default function OldCurriculaPage() {
  redirect("/training/portal/program");
}
