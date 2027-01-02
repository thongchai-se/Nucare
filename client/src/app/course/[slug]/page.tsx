import { ContentPageView } from "@/components/content-page-view";
import { contentPageMetadata } from "@/lib/content-pages.server";

type Props = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";
export const generateMetadata = async ({ params }: Props) => contentPageMetadata("COURSE", (await params).slug);

export default async function Page({ params }: Props) {
  return <ContentPageView kind="COURSE" slug={(await params).slug} />;
}
