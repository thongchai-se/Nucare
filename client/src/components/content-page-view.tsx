import { notFound } from "next/navigation";
import { ContentPageBody } from "@/components/content-page-body";
import LegalFooter from "@/components/legal-footer";
import { PublicHeader } from "@/components/public-header";
import type { ContentPageKind } from "@/lib/content-pages";
import { readContentPage } from "@/lib/content-pages.server";

/** หน้าอ่านเนื้อหาที่แอดมินเผยแพร่ */
export async function ContentPageView({ kind, slug }: { kind: ContentPageKind; slug: string }) {
  const page = await readContentPage(kind, slug);
  if (!page) notFound();
  return (
    <>
      <PublicHeader />
      <main className="mx-auto min-h-screen max-w-7xl px-4 pb-16 pt-28 sm:px-6 sm:pt-32 lg:px-8">
        <article className="max-w-3xl">
          <h1 className="text-pretty text-3xl font-semibold leading-tight text-slate-950 [overflow-wrap:anywhere] sm:text-4xl">{page.title}</h1>
          {page.summary ? <p className="mt-3 text-lg leading-8 text-slate-700">{page.summary}</p> : null}
          <div className="mt-8"><ContentPageBody body={page.body} /></div>
        </article>
      </main>
      <LegalFooter />
    </>
  );
}
