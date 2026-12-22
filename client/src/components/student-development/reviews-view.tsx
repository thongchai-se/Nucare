import { ReferralUpdates } from "@/components/referral-updates";
import { ScreeningReviewQueue } from "@/components/screening-review/screening-review-queue";
import { UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";

/** ผลคัดกรองที่ต้องมีคนติดต่อ แยกจากหน้าติดตามคนที่ยังไม่ทำแบบประเมิน */
export function ReviewsView({ onChanged, onCaseOpened }: { onChanged: () => void; onCaseOpened: () => void }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className={UI_PAGE_TITLE}>ผลที่ควรทบทวน</h1>
        <p className={UI_PAGE_DESCRIPTION}>คนที่ควรติดต่อก่อนอยู่บนสุด ติดต่อแล้วบันทึกการติดตามหรือส่งต่อ</p>
      </div>
      <ReferralUpdates viewer="staff" onCaseOpened={onCaseOpened} />
      <ScreeningReviewQueue
        basePath="/api/student-development/screening-reviews"
        viewer="staff"
        showAdvisorName
        onChanged={onChanged}
      />
    </div>
  );
}
