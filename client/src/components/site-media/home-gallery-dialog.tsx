"use client";

import { createElement, useId } from "react";
import { ActivityAlbum } from "./activity-album";
import { X } from "lucide-react";
import { AppDialogShell } from "@/components/ui/app-dialog-shell";
import type { HomeGalleryItem } from "@/lib/home-media";
import {
  getArticleStyles,
  getSiteMediaArticlePhotoIds,
  isArticleTag,
  type SiteMediaArticle,
} from "@/lib/site-media-article";
import styles from "./site-media-article.module.css";

function renderArticle(article: SiteMediaArticle, activityId: string): React.ReactNode[] {
  return article.map((node, index) => {
    if (typeof node === "string") return node;
    if (node.tag === "img") {
      if (!("photoId" in node)) return null;
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={index}
          data-activity-photo-id={node.photoId}
          src={`/api/site-media/${encodeURIComponent(activityId)}/photos/${node.photoId}`}
          alt={node.altText ?? ""}
          loading="lazy"
          className="mx-auto my-5 h-auto max-w-full"
        />
      );
    }
    if (!isArticleTag(node.tag)) return null;
    if (node.tag === "br") return <br key={index} />;
    return createElement(
      node.tag,
      { key: index, style: node.style ? getArticleStyles(node.style) : undefined },
      renderArticle(node.children, activityId),
    );
  });
}

export function HomeGalleryDialog({ item, onClose }: { item: HomeGalleryItem; onClose: () => void }) {
  const titleId = useId();
  const closeButton = (
    <button
      type="button"
      onClick={onClose}
      data-dialog-initial-focus
      className="ml-auto shrink-0 rounded-full bg-white p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-blue-700"
      aria-label="ปิด"
    >
      <X className="h-5 w-5" aria-hidden="true" />
    </button>
  );
  return (
    <AppDialogShell
      labelledBy={titleId}
      onEscape={onClose}
      panelClassName={item.articleContent ? "max-w-3xl" : "max-w-5xl"}
    >
      <div className="absolute right-3 top-3 z-10">
        <h2 id={titleId} className="sr-only">
          {item.title || (item.articleContent ? "บทความประกอบภาพ" : "ภาพขยาย")}
        </h2>
        {closeButton}
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <div className="bg-slate-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.src} alt={item.alt} className={`mx-auto w-full object-contain ${item.articleContent ? "max-h-[48dvh]" : "max-h-[75dvh]"}`} />
        </div>
        {item.articleContent ? (
          <article
            className={`${styles.article} mx-auto max-w-[72ch] overflow-x-auto px-5 py-6 sm:px-8 sm:py-8`}
            aria-labelledby={titleId}
            tabIndex={0}
          >
            {renderArticle(item.articleContent, item.id)}
          </article>
        ) : null}
        <ActivityAlbum
          key={item.id}
          activityId={item.id}
          protectedPhotoIds={getSiteMediaArticlePhotoIds(item.articleContent)}
        />
      </div>
    </AppDialogShell>
  );
}
