import { z } from "zod";

const articleTags = [
  "div", "p", "h2", "h3", "h4", "span", "strong", "em", "u", "s", "br",
  "ul", "ol", "li", "blockquote", "table", "tbody", "tr", "td", "th", "sup", "sub",
] as const;

type ArticleTag = (typeof articleTags)[number];
export type SiteMediaArticleImage =
  | { tag: "img"; photoId: number; altText?: string }
  | { tag: "img"; imageDataUrl: string; altText?: string };
type ArticleStyle = {
  textAlign?: "left" | "center" | "right" | "justify";
  marginLeft?: number;
  marginTop?: number;
  marginBottom?: number;
  textIndent?: number;
  fontSize?: number;
  lineHeightPx?: number;
  fontWeight?: "bold";
  fontStyle?: "italic";
  textDecoration?: "underline" | "line-through" | "underline line-through";
};
type ArticleNode =
  | string
  | SiteMediaArticleImage
  | { tag: ArticleTag; style?: ArticleStyle; children: ArticleNode[] };

export type SiteMediaArticle = ArticleNode[];

const MAX_PENDING_IMAGE_URL_LENGTH = 3_500_000;

/** ตรวจขนาดรวมหลังแปลงเป็น base64 ก่อนเพิ่มรูปชุดใหม่ลงในฉบับร่าง */
export function validatePendingArticlePhotos(
  existingLength: number,
  files: readonly Pick<File, "size" | "type" | "name">[],
): string | null {
  let total = existingLength;
  for (const file of files) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size === 0 || file.size > 2 * 1024 * 1024) {
      return `${file.name} ต้องเป็น JPEG, PNG หรือ WebP ที่มีขนาดไม่เกิน 2 MB และไม่ใช่ไฟล์ว่าง`;
    }
    total += `data:${file.type};base64,`.length + 4 * Math.ceil(file.size / 3);
  }
  return total > MAX_PENDING_IMAGE_URL_LENGTH
    ? "รูปใหม่รวมกันใหญ่เกินกว่าจะบันทึกในครั้งเดียว กรุณาเลือกรูปให้น้อยลง หรือบันทึกรูปที่แทรกไว้ก่อน"
    : null;
}

const titleSchema = z.string().trim().max(120, "ชื่อยาวเกิน 120 ตัวอักษร");
const requiredTitleSchema = titleSchema.min(1, "กรุณาระบุชื่อภาพ");

export function validateMediaTitle(title: string, required: boolean) {
  return (required ? requiredTitleSchema : titleSchema).safeParse(title);
}

const aliases = new Map([
  ["b", "strong"], ["i", "em"], ["strike", "s"], ["font", "span"],
  ["h1", "h2"], ["h5", "h4"], ["h6", "h4"], ["thead", "tbody"], ["tfoot", "tbody"],
]);
const allowedTags: ReadonlySet<string> = new Set(articleTags);
const discardedTags = new Set(["script", "style", "svg", "iframe", "object", "noscript", "template", "head"]);

function cssPixels(value: string, min: number, max: number): number | undefined {
  const match = /^([\d.]+)(px|pt|in|cm|mm)$/.exec(value);
  if (!match) return undefined;
  const scale = { px: 1, pt: 4 / 3, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
  const pixels = Number(match[1]) * scale[match[2] as keyof typeof scale];
  return Number.isFinite(pixels) ? Math.min(max, Math.max(min, Math.round(pixels))) : undefined;
}

/** เก็บเฉพาะรูปแบบข้อความจากเครื่องมือแก้ไขและคลิปบอร์ด */
function readArticleStyle(element: HTMLElement): ArticleStyle | undefined {
  const css = element.style;
  if (!css) return undefined;
  const style: ArticleStyle = {};
  const alignment = css.textAlign || element.getAttribute("align");
  if (alignment === "left" || alignment === "center" || alignment === "right" || alignment === "justify") {
    style.textAlign = alignment;
  }
  const margin = cssPixels(css.marginLeft || css.paddingLeft, 0, 96);
  const marginTop = cssPixels(css.marginTop, 0, 96);
  const marginBottom = cssPixels(css.marginBottom, 0, 96);
  const indent = cssPixels(css.textIndent, 0, 64);
  const size = cssPixels(css.fontSize, 10, 48);
  const lineHeight = cssPixels(css.lineHeight, 12, 96);
  if (margin) style.marginLeft = margin;
  if (marginTop !== undefined) style.marginTop = marginTop;
  if (marginBottom !== undefined) style.marginBottom = marginBottom;
  if (indent) style.textIndent = indent;
  if (size) style.fontSize = size;
  if (lineHeight) style.lineHeightPx = lineHeight;
  if (css.fontWeight === "bold" || Number(css.fontWeight) >= 600) style.fontWeight = "bold";
  if (css.fontStyle === "italic") style.fontStyle = "italic";
  const decoration = css.textDecorationLine || css.textDecoration;
  const underline = decoration.includes("underline");
  const strike = decoration.includes("line-through");
  if (underline) style.textDecoration = strike ? "underline line-through" : "underline";
  else if (strike) style.textDecoration = "line-through";
  return Object.keys(style).length ? style : undefined;
}

/** แปลง DOM เป็นบทความโดยทิ้งแท็กและแอตทริบิวต์ที่ใช้รันโค้ดหรือโหลดทรัพยากร */
export function readSiteMediaArticle(root: ParentNode): SiteMediaArticle | null {
  let nodeCount = 0;
  let textLength = 0;
  let imageDataUrlLength = 0;
  let hasText = false;
  let hasImage = false;
  const sizeError = "บทความหรือรูปมีขนาดใหญ่หรือซ้อนหลายชั้นเกินไป กรุณาลดขนาดแล้วลองอีกครั้ง";

  const readChildren = (parent: ParentNode, depth: number, output: SiteMediaArticle) => {
    for (const child of parent.childNodes) {
      if (++nodeCount > 2_000 || depth > 16) throw new Error(sizeError);
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? "";
        textLength += text.length;
        if (textLength > 50_000) throw new Error(sizeError);
        hasText ||= Boolean(text.trim());
        output.push(text);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const element = child as HTMLElement;
        const name = element.localName;
        if (discardedTags.has(name)) continue;
        if (element.dataset.articleImageRemove === "true") continue;
        if (element.dataset.articleImageWrapper === "true") {
          readChildren(element, depth + 1, output);
          continue;
        }
        if (name === "img") {
          const photoId = Number(element.dataset.activityPhotoId);
          const altText = element.getAttribute("alt")?.trim().slice(0, 200);
          if (Number.isSafeInteger(photoId) && photoId > 0) {
            output.push({ tag: "img", photoId, ...(altText ? { altText } : {}) });
            hasImage = true;
            continue;
          }
          const imageDataUrl = element.dataset.pendingImageDataUrl;
          if (!imageDataUrl?.startsWith("data:image/")) continue;
          imageDataUrlLength += imageDataUrl.length;
          if (imageDataUrlLength > MAX_PENDING_IMAGE_URL_LENGTH) throw new Error(sizeError);
          output.push({ tag: "img", imageDataUrl, ...(altText ? { altText } : {}) });
          hasImage = true;
          continue;
        }
        const tag = aliases.get(name) ?? name;
        const style = readArticleStyle(element);
        if (!allowedTags.has(tag) && !style) {
          readChildren(element, depth + 1, output);
          continue;
        }
        const children: SiteMediaArticle = [];
        readChildren(element, depth + 1, children);
        output.push({ tag: allowedTags.has(tag) ? tag as ArticleTag : "span", style, children });
      }
    }
  };

  const article: SiteMediaArticle = [];
  readChildren(root, 1, article);
  return hasText || hasImage ? article : null;
}

/** สร้าง DOM สำหรับตัวแก้ไขจากข้อมูลที่จัดรูปแบบไว้แล้ว */
export function createArticleFragment(
  article: SiteMediaArticle | null,
  photoUrl: (photoId: number) => string,
): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const appendNodes = (parent: DocumentFragment | HTMLElement, nodes: SiteMediaArticle) => {
    for (const node of nodes) {
      if (typeof node === "string") {
        parent.append(node);
      } else if (node.tag === "img") {
        const image = document.createElement("img");
        if ("photoId" in node) {
          image.dataset.activityPhotoId = String(node.photoId);
          image.src = photoUrl(node.photoId);
        } else {
          image.dataset.pendingImageDataUrl = node.imageDataUrl;
          image.src = node.imageDataUrl;
        }
        image.alt = node.altText ?? "";
        image.tabIndex = 0;
        parent.append(image);
      } else if (allowedTags.has(node.tag)) {
        const element = document.createElement(node.tag);
        if (node.style) {
          const styles = getArticleStyles(node.style);
          for (const [property, value] of Object.entries(styles)) {
            if (value !== undefined) Object.assign(element.style, { [property]: value });
          }
        }
        appendNodes(element, node.children);
        parent.append(element);
      }
    }
  };
  if (article) appendNodes(fragment, article);
  return fragment;
}

/** ตรวจชื่อแท็กก่อนส่งให้ React สร้างองค์ประกอบบนหน้าเผยแพร่ */
export function isArticleTag(tag: string): tag is ArticleTag {
  return allowedTags.has(tag);
}

/** คืนรหัสรูปที่บทความอ้างถึง โดยไม่ซ้ำกัน */
export function getSiteMediaArticlePhotoIds(article: SiteMediaArticle | null | undefined): number[] {
  const photoIds = new Set<number>();
  const pending = [...(article ?? [])].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    if (typeof node === "string") continue;
    if (node.tag === "img") {
      if ("photoId" in node) photoIds.add(node.photoId);
      continue;
    }
    pending.push(...node.children.slice().reverse());
  }
  return Array.from(photoIds);
}

/** เติมรูปอัลบั้มเดิมที่ยังไม่อยู่ในบทความ โดยรักษาลำดับรูปและไม่เพิ่มรูปซ้ำ */
export function appendUnlinkedPhotoImages(
  article: SiteMediaArticle | null,
  photos: Array<{ id: number; caption: string }>,
): SiteMediaArticle | null {
  const linkedPhotoIds = new Set(getSiteMediaArticlePhotoIds(article));
  const result = [...(article ?? [])];

  for (const photo of photos) {
    if (!Number.isSafeInteger(photo.id) || photo.id <= 0 || linkedPhotoIds.has(photo.id)) continue;
    linkedPhotoIds.add(photo.id);
    const altText = photo.caption.trim().slice(0, 200);
    result.push({ tag: "img", photoId: photo.id, ...(altText ? { altText } : {}) });
  }

  return result.length ? result : null;
}

/** ใช้รูปแบบชุดเดียวกันในตัวแก้ไขและบทความเผยแพร่ */
export function getArticleStyles(style: ArticleStyle = {}) {
  const px = (value?: number) => value === undefined ? undefined : `${value}px`;
  return {
    fontSize: px(style.fontSize),
    marginLeft: px(style.marginLeft),
    marginTop: px(style.marginTop),
    marginBottom: px(style.marginBottom),
    textIndent: px(style.textIndent),
    lineHeight: px(style.lineHeightPx),
    textAlign: style.textAlign,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
    textDecoration: style.textDecoration,
  };
}
