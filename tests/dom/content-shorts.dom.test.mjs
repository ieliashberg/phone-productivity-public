import test from "node:test";
import assert from "node:assert/strict";
import { createContentTestEnvironment, flushDom } from "../helpers/dom-test-env.mjs";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";

test("content script hides the mobile Shorts bottom-nav tab on boot", async () => {
  const environment = await createContentTestEnvironment();

  try {
    const hiddenNode = environment.document.querySelector('ytm-pivot-bar-item-renderer[data-yt-ext-hidden="1"]');
    assert.ok(hiddenNode, "expected a hidden bottom-nav item");
    assert.equal(hiddenNode.getAttribute("data-yt-ext-hide-reason"), "bottom-nav-text");
  } finally {
    environment.cleanup();
  }
});

test("content script can hide a Shorts tab that appears on rerender", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-home-no-shorts-nav.html"]
  });

  try {
    const nav = environment.document.querySelector("ytm-pivot-bar-renderer");
    assert.ok(nav, "expected a bottom nav fixture");
    assert.equal(
      environment.document.querySelector('[data-yt-ext-hide-reason="bottom-nav-text"]'),
      null
    );

    const item = environment.document.createElement("ytm-pivot-bar-item-renderer");
    item.innerHTML = '<a href="/shorts"><span>Shorts</span></a>';
    nav.appendChild(item);

    environment.window.__YT_EXT_DEBUG__.runPass("test-rerender");
    await flushDom(environment.window);

    assert.equal(item.getAttribute("data-yt-ext-hidden"), "1");
    assert.equal(item.getAttribute("data-yt-ext-hide-reason"), "bottom-nav-text");
  } finally {
    environment.cleanup();
  }
});

test("content script leaves the Shorts tab visible when the app toggle is off", async () => {
  const environment = await createContentTestEnvironment({
    runtimeStub: createBrowserRuntimeStub({
      initialStorage: {
        ytExtShortFormVisibilityConfig: {
          hideYouTubeShorts: false,
          hideInstagramReels: true
        }
      }
    })
  });

  try {
    const shortsLink = environment.document.querySelector('ytm-pivot-bar-renderer a[href="/shorts"]');
    const hiddenNode = environment.document.querySelector('ytm-pivot-bar-item-renderer[data-yt-ext-hidden="1"]');

    assert.ok(shortsLink, "expected a Shorts nav link in the fixture");
    assert.equal(hiddenNode, null);
    assert.equal(shortsLink.closest("ytm-pivot-bar-item-renderer")?.getAttribute("data-yt-ext-hidden"), null);
  } finally {
    environment.cleanup();
  }
});
