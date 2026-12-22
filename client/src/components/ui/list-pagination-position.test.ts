import assert from "node:assert/strict";
import test from "node:test";
import { getPaginationScroller, restorePaginationPosition } from "./list-pagination-position";

function positionFixture(contentTop: number, initialScrollTop: number, maxScrollTop = Infinity) {
  const scroller = {
    scrollTop: initialScrollTop,
    scrollTo({ top }: { top: number }) {
      this.scrollTop = Math.min(maxScrollTop, Math.max(0, top));
    },
  };
  const button = {
    getBoundingClientRect: () => ({
      top: contentTop - scroller.scrollTop,
    }),
  };
  return {
    button: button as unknown as HTMLElement,
    scroller: scroller as unknown as Element,
  };
}

test("keeps the button in place when the list grows or shrinks", () => {
  for (const [contentTop, expectedScrollTop] of [[850, 550], [650, 350]]) {
    const { button, scroller } = positionFixture(contentTop, 450);
    restorePaginationPosition(button, scroller, 300);
    assert.equal(button.getBoundingClientRect().top, 300);
    assert.equal(scroller.scrollTop, expectedScrollTop);
  }
});

test("lets the footer follow a shorter list when the scroller reaches the top", () => {
  const { button, scroller } = positionFixture(210, 80);
  restorePaginationPosition(button, scroller, 300);
  assert.equal(scroller.scrollTop, 0);
  assert.equal(button.getBoundingClientRect().top, 210);
});

test("stops compensating at the bottom of the scrolling panel", () => {
  const { button, scroller } = positionFixture(850, 450, 490);
  restorePaginationPosition(button, scroller, 300);
  assert.equal(scroller.scrollTop, 490);
  assert.equal(button.getBoundingClientRect().top, 360);
});

test("leaves subpixel differences alone", () => {
  const { button, scroller } = positionFixture(750.5, 450);
  restorePaginationPosition(button, scroller, 300);
  assert.equal(scroller.scrollTop, 450);
});

test("chooses the scrolling panel and falls back to the document", () => {
  const root = { scrollHeight: 800, clientHeight: 800 };
  const main = { overflowY: "auto", scrollHeight: 1000, clientHeight: 800, parentElement: null };
  const card = { overflowY: "hidden", scrollHeight: 900, clientHeight: 500, parentElement: main };
  const document = {
    scrollingElement: root,
    defaultView: { getComputedStyle: (element: { overflowY: string }) => element },
  };
  const button = { ownerDocument: document, parentElement: card } as unknown as HTMLElement;

  assert.equal(getPaginationScroller(button), main);
  main.scrollHeight = 800;
  assert.equal(getPaginationScroller(button), main);
  root.scrollHeight = 1000;
  assert.equal(getPaginationScroller(button), root);
});
