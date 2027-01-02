import Link from "next/link";
import LegalFooter from "@/components/legal-footer";
import { PublicHeader } from "@/components/public-header";
import { contentPageHref } from "@/lib/content-pages";
import { readContentPageLinks } from "@/lib/content-pages.server";
import { publicPageMetadata } from "@/lib/seo-pages";

export const dynamic = "force-dynamic";
export const generateMetadata = () => publicPageMetadata("/course");

export default async function CoursesPage() {
  const courses = (await readContentPageLinks()).filter(({ kind }) => kind === "COURSE");
  return (
    <>
      <PublicHeader />
      <main className="mx-auto min-h-screen max-w-7xl px-4 pb-16 pt-28 sm:px-6 sm:pt-32 lg:px-8">
        <h1 className="text-3xl font-semibold text-slate-900 sm:text-4xl">หลักสูตร</h1>
        {courses.length ? (
          <ul className="mt-6 divide-y divide-slate-200 border-y border-slate-200">
            {courses.map((course) => (
              <li key={course.slug} className="py-5">
                <h2 className="text-lg font-semibold leading-snug">
                  <Link href={contentPageHref(course)} className="text-blue-800 underline-offset-4 hover:underline [overflow-wrap:anywhere]">{course.title}</Link>
                </h2>
                {course.summary ? <p className="mt-1 max-w-3xl leading-7 text-slate-700">{course.summary}</p> : null}
              </li>
            ))}
          </ul>
        ) : <p className="mt-6 text-slate-700">ยังไม่มีข้อมูลหลักสูตร</p>}
      </main>
      <LegalFooter />
    </>
  );
}
