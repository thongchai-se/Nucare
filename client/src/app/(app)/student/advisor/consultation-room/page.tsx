"use client";

import { Suspense, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { OpenConsultationWorkspace } from "@/components/open-consultation-workspace";
import roomStyles from "@/components/open-consultation-workspace.module.css";
import { StudentPageShell } from "@/components/student-page-shell";
import { StudentTaskHeader } from "@/components/student/student-task-header";
import { InlineLoader } from "@/components/ui/page-loader";
import type { PageExitRequest } from "@/hooks/use-page-exit-guard";
import { consultationModeSchema } from "@/lib/open-consultation";
import styles from "../advisor.module.css";

function StudentConsultationRoomContent() {
  const exitGuard = useRef<PageExitRequest | null>(null);
  const mode = consultationModeSchema.safeParse(useSearchParams().get("mode"));

  return (
    <StudentPageShell activePage="advisor" compact exitGuardRef={exitGuard} canvasClassName={`${styles.canvas} ${roomStyles.studentCanvas}`} contentClassName="mx-auto max-w-7xl space-y-3 lg:space-y-6 lg:pb-16 xl:pb-12">
      {({ user }) => (
        <>
          <StudentTaskHeader href="/student/advisor" backLabel="กลับหน้าปรึกษา" title="แชทข้อความกับผู้เชี่ยวชาญ" />
          <OpenConsultationWorkspace key={user.id} audience="STUDENT" exitGuardRef={exitGuard} initialMode={mode.data} />
        </>
      )}
    </StudentPageShell>
  );
}

export default function StudentConsultationRoomPage() {
  return (
    <Suspense fallback={<InlineLoader variant="chat" label="กำลังโหลดห้องสนทนา" className="mx-auto max-w-7xl p-4" />}>
      <StudentConsultationRoomContent />
    </Suspense>
  );
}
