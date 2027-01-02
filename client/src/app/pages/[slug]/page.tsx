import { ContentPageView } from "@/components/content-page-view";
import { contentPageMetadata } from "@/lib/content-pages.server";

type Props = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";
export const generateMetadata = async ({ params }: Props) => contentPageMetadata("PAGE", (await params).slug);

export default async function Page({ params }: Props) {
  return <ContentPageView kind="PAGE" slug={(await params).slug} />;
}
