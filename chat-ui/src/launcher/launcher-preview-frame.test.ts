import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startLauncher } from "@/launcher/launcher";

/**
 * The widget editor shows the tenant's own home page in a frame behind the
 * preview widget. The real widget on that page must not start: two chats on
 * the stage, and a real visitor registered for every editor visit.
 */
function setup() {
  (window as any).AlphaRecallChat = { restUrl: "https://site.test/wp-json/alpharecall/v1", streamUrl: "", config: { motionStyle: "none" } };
  const root = document.createElement("div");
  root.id = "alpharecall-chat-root";
  document.body.appendChild(root);
  return root;
}

function setFrameElement(value: Element | null) {
  Object.defineProperty(window, "frameElement", { configurable: true, value });
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => {
  setFrameElement(null);
  delete (window as any).AlphaRecallChat;
});

describe("launcher in the editor's site preview", () => {
  it("does not start inside the editor's site frame", () => {
    const frame = document.createElement("iframe");
    frame.setAttribute("data-alpharecall-site-preview", "");
    setFrameElement(frame);
    const root = setup();
    expect(startLauncher()).toBeNull();
    expect(root.hasAttribute("data-ar-launcher")).toBe(false);
    expect(document.body.classList.contains("ar-chat-host")).toBe(false);
  });

  it("still starts in any other frame", () => {
    setFrameElement(document.createElement("iframe"));
    const root = setup();
    expect(startLauncher()).not.toBeNull();
    expect(root.hasAttribute("data-ar-launcher")).toBe(true);
  });
});
