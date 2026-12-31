import { HomePage } from "@/components/home-page";
import { publicPageMetadata } from "@/lib/seo-pages";

export const revalidate = 60;
export const generateMetadata = () => publicPageMetadata("/");

export default function Page() {
  return <HomePage />;
}
