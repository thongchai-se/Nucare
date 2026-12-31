import { parseContentBody, splitLinks } from "@/lib/content-pages";

function RichText({ text }: { text: string }) {
  return splitLinks(text).map((part, index) => part.href
    ? <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-800 underline underline-offset-2 [overflow-wrap:anywhere]">{part.text}</a>
    : <span key={index}>{part.text}</span>);
}

/** เนื้อหาหน้าเว็บที่แอดมินเขียน ใช้ทั้งหน้าจริงและตัวอย่างในฟอร์ม */
export function ContentPageBody({ body }: { body: string }) {
  return (
    <div className="space-y-4 text-base leading-8 text-slate-800 [overflow-wrap:anywhere]">
      {parseContentBody(body).map((block, index) => block.type === "heading"
        ? <h2 key={index} className="pt-4 text-xl font-semibold leading-snug text-slate-950 first:pt-0 sm:text-2xl">{block.text}</h2>
        : block.type === "list"
          ? <ul key={index} className="list-disc space-y-1.5 pl-6">{block.items.map((item, itemIndex) => <li key={itemIndex}><RichText text={item} /></li>)}</ul>
          : <p key={index} className="whitespace-pre-line"><RichText text={block.text} /></p>)}
    </div>
  );
}
