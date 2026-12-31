import { publicPageMetadata } from "@/lib/seo-pages";
import { PublicHeader } from "@/components/public-header";
import LegalFooter from "@/components/legal-footer";
import { ActivityCollection } from "@/components/home-media-section";

export const revalidate = 60;
export const generateMetadata = () => publicPageMetadata("/activities");

export default function ActivitiesPage() {
  return (
    <>
      <PublicHeader activePath="/activities" />
      <main className="mx-auto min-h-screen max-w-7xl px-4 pb-16 pt-28 sm:px-6 sm:pt-32 lg:px-8">
        <ActivityCollection />
      </main>
      <LegalFooter />
    </>
  );
}
