import { redirect } from "next/navigation";

export default function LegacySiteMediaPage() {
  redirect("/student-development?view=publicity");
}
