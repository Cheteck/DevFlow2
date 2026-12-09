import { describe, expect, it } from "vitest";
import { prefersHtml, renderHealthPage } from "./health-page.js";

describe("health page", () => {
  it("renders an interactive dashboard linked to the machine endpoints", () => {
    const html = renderHealthPage({ timestamp: "2026-12-07T12:00:00.000Z" });

    expect(html).toContain("Santé du serveur");
    expect(html).toContain("Rafraîchissement automatique");
    expect(html).toContain("/health/ready");
    expect(html).toContain("/healthz");
    expect(html).toContain("2026-12-07T12:00:00.000Z");
  });

  it("escapes the server timestamp", () => {
    const html = renderHealthPage({ timestamp: '<script>alert("x")</script>' });

    expect(html).not.toContain('<script>alert("x")</script>');
    expect(html).toContain("&lt;script&gt;");
  });

  it("negotiates HTML only for clients that accept it", () => {
    expect(prefersHtml("text/html,application/xhtml+xml")).toBe(true);
    expect(prefersHtml("application/json")).toBe(false);
    expect(prefersHtml(undefined)).toBe(false);
  });
});
