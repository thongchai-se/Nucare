import { redirect } from "next/navigation";

export default function LegacySurveysPage() {
  redirect("/student-development?view=surveys");
}
