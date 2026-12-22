import assert from "node:assert/strict";
import test from "node:test";
import { handlePageExitHistory, registerPageExitHistory } from "./page-exit-history";

test("dispatches history events only to the currently mounted exit guard", () => {
  const event = new Event("popstate") as PopStateEvent;
  const handled: PopStateEvent[] = [];
  const removePrevious = registerPageExitHistory(() => assert.fail("stale exit guard ran"));
  const removeCurrent = registerPageExitHistory((navigation) => handled.push(navigation));
  removePrevious();

  handlePageExitHistory(event);
  removeCurrent();
  handlePageExitHistory(event);

  assert.deepEqual(handled, [event]);
});
