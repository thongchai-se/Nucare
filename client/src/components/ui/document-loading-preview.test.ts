import assert from "node:assert/strict";
import { test } from "node:test";
import { hasPendingDocumentPreview } from "./document-loading-preview";

function previewFixture() {
  const pageLoaders: HTMLElement[] = [];
  const previews: HTMLElement[] = [];
  const content = {
    hidden: true,
    querySelectorAll: (selector: string) =>
      selector === "[data-page-loading]" ? pageLoaders : previews,
  } as unknown as HTMLElement;

  return { content, pageLoaders, previews };
}

test("reload waits for the last inline preview after the full-page fallback is gone", () => {
  const { content, pageLoaders, previews } = previewFixture();
  const inlinePreview = { parentElement: content, style: {} } as HTMLElement;
  previews.push(inlinePreview);
  assert.equal(hasPendingDocumentPreview(content, "reload"), true);
  assert.equal(hasPendingDocumentPreview(content, "navigate"), false);

  const pageLoader = { parentElement: content, style: {} } as HTMLElement;
  pageLoaders.push(pageLoader);
  previews.push(pageLoader);
  assert.equal(hasPendingDocumentPreview(content, "navigate"), true);
  assert.equal(hasPendingDocumentPreview(content), true);

  pageLoaders.pop();
  previews.pop();
  assert.equal(hasPendingDocumentPreview(content, "reload"), true);
  previews.pop();
  assert.equal(hasPendingDocumentPreview(content, "reload"), false);
});

test("hidden streaming fallbacks do not keep the document loader active", () => {
  const { content, pageLoaders, previews } = previewFixture();
  const hiddenContainers = [
    { hidden: true, style: {}, parentElement: content },
    { hidden: false, style: { display: "none" }, parentElement: content },
  ];
  for (const container of hiddenContainers) {
    const loader = { parentElement: container, style: {} } as HTMLElement;
    pageLoaders.push(loader);
    previews.push(loader);
  }

  assert.equal(hasPendingDocumentPreview(content, "reload"), false);
  assert.equal(hasPendingDocumentPreview(content, "navigate"), false);
});
