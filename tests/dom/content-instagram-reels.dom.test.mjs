import test from "node:test";
import assert from "node:assert/strict";
import { createContentTestEnvironment, flushDom } from "../helpers/dom-test-env.mjs";
import { createBrowserRuntimeStub } from "../helpers/fake-browser-runtime.mjs";

function getVisibleNavChildren(container) {
  return Array.from(container.children).filter((child) =>
    child.getAttribute("data-yt-ext-hidden") !== "1"
  );
}

test("content script hides the Instagram Reels bottom-nav tab on boot", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home-reels-nav.html"],
    url: "https://www.instagram.com/"
  });

  try {
    const tablist = environment.document.querySelector('[role="tablist"]');
    const hiddenNode = environment.document.querySelector('[role="tablist"] > [data-yt-ext-hidden="1"]');
    const visibleChildren = getVisibleNavChildren(tablist);

    assert.ok(tablist, "expected an Instagram tablist");
    assert.ok(hiddenNode, "expected a hidden Instagram nav item");
    assert.equal(hiddenNode.getAttribute("data-yt-ext-hide-reason"), "instagram-nav-link");
    assert.equal(hiddenNode.querySelector('a[href="/reels/"]') !== null, true);
    assert.equal(tablist.style.getPropertyValue("display"), "flex");
    assert.equal(tablist.style.getPropertyValue("justify-content"), "space-evenly");
    assert.equal(visibleChildren.length, 4);
    visibleChildren.forEach((child) => {
      assert.equal(child.style.getPropertyValue("flex"), "1 1 0px");
      assert.equal(child.style.getPropertyValue("width"), "0px");
    });
  } finally {
    environment.cleanup();
  }
});

test("content script can hide an Instagram Reels tab that appears on rerender", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home.html"],
    url: "https://www.instagram.com/"
  });

  try {
    const tablist = environment.document.createElement("div");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Instagram bottom bar");
    tablist.innerHTML = `
      <div><a href="/"><span>Home</span></a></div>
      <div><a href="/explore/"><span>Search</span></a></div>
      <div><a href="/direct/inbox/"><span>Messages</span></a></div>
    `;
    environment.document.body.appendChild(tablist);

    assert.equal(
      environment.document.querySelector('[data-yt-ext-hide-reason="instagram-nav-link"]'),
      null
    );

    const item = environment.document.createElement("div");
    item.innerHTML = '<a href="/reels/" role="tab"><svg aria-label="Reels"></svg></a>';
    tablist.appendChild(item);

    environment.window.__YT_EXT_DEBUG__.runPass("test-instagram-rerender");
    await flushDom(environment.window);

    assert.equal(item.getAttribute("data-yt-ext-hidden"), "1");
    assert.equal(item.getAttribute("data-yt-ext-hide-reason"), "instagram-nav-link");
    assert.equal(tablist.style.getPropertyValue("display"), "flex");
    assert.equal(tablist.style.getPropertyValue("justify-content"), "space-evenly");
  } finally {
    environment.cleanup();
  }
});

test("content script can hide an Instagram Reels page link outside navigation roots", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home-reels-page-link.html"],
    url: "https://www.instagram.com/"
  });

  try {
    const hiddenNode = environment.document.querySelector('a[href="/reels/"][data-yt-ext-hidden="1"]');
    assert.ok(hiddenNode, "expected the explicit Reels page link to be hidden");
    assert.equal(hiddenNode.getAttribute("data-yt-ext-hide-reason"), "instagram-page-link");
  } finally {
    environment.cleanup();
  }
});

test("content script collapses the full Instagram row item when Reels is nested outside nav roots", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home-reels-row-fallback.html"],
    url: "https://www.instagram.com/"
  });

  try {
    const row = environment.document.querySelector(".instagram-row");
    const hiddenItem = environment.document.querySelector('.instagram-row > [data-yt-ext-hidden="1"]');
    const visibleChildren = getVisibleNavChildren(row);

    assert.ok(row, "expected the Instagram row fallback fixture");
    assert.ok(hiddenItem, "expected the nested Reels row item to be hidden");
    assert.equal(hiddenItem.querySelector('a[href="/reels/"]') !== null, true);
    assert.equal(hiddenItem.getAttribute("data-yt-ext-hide-reason"), "instagram-page-link");
    assert.equal(row.style.getPropertyValue("display"), "flex");
    assert.equal(row.style.getPropertyValue("justify-content"), "space-evenly");
    assert.equal(visibleChildren.length, 3);
    visibleChildren.forEach((child) => {
      assert.equal(child.style.getPropertyValue("flex"), "1 1 0px");
      assert.equal(child.style.getPropertyValue("width"), "0px");
    });
  } finally {
    environment.cleanup();
  }
});

test("content script leaves the Instagram Reels tab visible when the app toggle is off", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["instagram", "home-reels-nav.html"],
    url: "https://www.instagram.com/",
    runtimeStub: createBrowserRuntimeStub({
      initialStorage: {
        ytExtShortFormVisibilityConfig: {
          hideYouTubeShorts: true,
          hideInstagramReels: false
        }
      }
    })
  });

  try {
    const tablist = environment.document.querySelector('[role="tablist"]');
    const reelsLink = environment.document.querySelector('a[href="/reels/"]');
    const hiddenNode = environment.document.querySelector('[role="tablist"] > [data-yt-ext-hidden="1"]');

    assert.ok(tablist, "expected an Instagram tablist");
    assert.ok(reelsLink, "expected a Reels nav link in the fixture");
    assert.equal(hiddenNode, null);
    assert.equal(tablist.style.getPropertyValue("justify-content"), "");
    assert.equal(reelsLink.getAttribute("data-yt-ext-hidden"), null);
  } finally {
    environment.cleanup();
  }
});
