import { redirect } from "next/navigation";

export default function LegacyAnnouncementsPage() {
  redirect("/student-development?view=announcements");
}
