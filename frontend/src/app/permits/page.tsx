import { redirect } from "next/navigation";

// Browse was merged into My Leads (search, filters and tabs live there now).
export default function PermitsPage() {
  redirect("/feed");
}