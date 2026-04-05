import test from "node:test";
import assert from "node:assert/strict";
import { createContentTestEnvironment } from "../helpers/dom-test-env.mjs";

test("content script applies watch-page blocks and disables autoplay", async () => {
  const environment = await createContentTestEnvironment({
    fixture: ["youtube", "m-watch-related.html"],
    url: "https://m.youtube.com/watch?v=abc123",
    beforeEval(window) {
      const autoplayToggle = window.document.querySelector("[data-test-autoplay-toggle]");
      autoplayToggle?.addEventListener("click", () => {
        autoplayToggle.dataset.clicked = String(Number(autoplayToggle.dataset.clicked || "0") + 1);
        autoplayToggle.setAttribute("aria-checked", "false");
      });
    }
  });

  try {
    assert.equal(
      environment.document.documentElement.getAttribute("data-yt-ext-watch-block"),
      "1"
    );
    assert.equal(
      environment.document.documentElement.getAttribute("data-yt-ext-watch-ad-block"),
      "1"
    );

    const autoplayToggle = environment.document.querySelector("[data-test-autoplay-toggle]");
    assert.equal(autoplayToggle?.dataset.clicked, "1");
    assert.equal(autoplayToggle?.getAttribute("aria-checked"), "false");
  } finally {
    environment.cleanup();
  }
});
