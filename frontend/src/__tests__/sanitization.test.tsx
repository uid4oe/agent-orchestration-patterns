import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentAvatar,
  DEFAULT_AGENT_COLORS,
  getAgentColors,
  getAgentMonogram,
} from "../components/AgentAvatar.tsx";
import { MarkdownRenderer } from "../components/MarkdownRenderer.tsx";
import type { RecordedStreamEvent } from "../types.ts";
import {
  isExternalHttpUrl,
  sanitizeMarkdownUrl,
} from "../utils/markdown-url.ts";
import { analyzeRecordedEvents } from "../utils/trace-analytics.ts";
import {
  buildExportFilename,
  buildTraceMarkdownExport,
  downloadTextFile,
  sanitizeFilename,
} from "../utils/trace-export.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("sanitizeMarkdownUrl and isExternalHttpUrl", () => {
  it("rejects dangerous schemes, control characters, empty strings, and protocol-relative URLs", () => {
    const blockedUrls: Array<string | undefined> = [
      undefined,
      "",
      "   ",
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "\tjavascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "irc://irc.example.org/channel",
      "xmpp:user@example.org",
      "file:///etc/passwd",
      "//evil.example/phish",
      "/\\evil.example/phish",
      "\\\\evil.example\\share",
      "https://example.com/\x00null",
      "https://example.com/\x1fctrl",
      "https://example.com/\x7fdel",
      "https:no-slashes.example",
      "mailto:",
      "mailto:   ",
    ];

    for (const url of blockedUrls) {
      expect(sanitizeMarkdownUrl(url), `expected blocked: ${String(url)}`).toBeNull();
    }
  });

  it("allows http, https, mailto, hash fragments, and safe relative paths", () => {
    const allowedUrls = [
      "https://example.com/docs?q=1#top",
      "http://example.com/page",
      "HTTP://EXAMPLE.COM/UPPER",
      "mailto:team@example.com",
      "#section-2",
      "/docs/router",
      "./local/path",
      "../parent/path",
      "?pattern=router",
    ];

    for (const url of allowedUrls) {
      expect(sanitizeMarkdownUrl(url), `expected allowed: ${url}`).toBe(url);
    }

    expect(isExternalHttpUrl("https://example.com")).toBe(true);
    expect(isExternalHttpUrl("http://example.com")).toBe(true);
    expect(isExternalHttpUrl("HTTPS://EXAMPLE.COM")).toBe(true);
    expect(isExternalHttpUrl("mailto:team@example.com")).toBe(false);
    expect(isExternalHttpUrl("#section")).toBe(false);
    expect(isExternalHttpUrl("/docs")).toBe(false);
  });
});

describe("MarkdownRenderer sanitization, image neutralization, and heading remapping", () => {
  it("neutralizes dangerous link protocols and protocol-relative URLs into inert spans with zero clickable hrefs", () => {
    const vectors = [
      "[js](javascript:alert(1))",
      "[mixed](JaVaScRiPt:alert(1))",
      "[tab](\tjavascript:alert(1))",
      "[vbs](vbscript:msgbox(1))",
      "[html](data:text/html,<script>alert(1)</script>)",
      "[svg](data:image/svg+xml,%3Csvg%20onload=alert(1)%3E)",
      "[irc](irc://irc.example.org/room)",
      "[xmpp](xmpp:user@example.org)",
      "[file](file:///etc/passwd)",
      "[proto-rel](//evil.example/phish)",
    ];

    const { container } = render(
      <MarkdownRenderer content={vectors.join("\n\n")} />,
    );

    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.querySelectorAll("[href]")).toHaveLength(0);
    expect(container.textContent).toContain("js");
    expect(container.textContent).toContain("proto-rel");

    const inertSpans = container.querySelectorAll("span.decoration-dotted");
    expect(inertSpans.length).toBeGreaterThanOrEqual(vectors.length);
  });

  it("renders external HTTP(S) links with noopener noreferrer and screen-reader new-tab hint, while keeping mailto, anchor, and relative links in-tab", () => {
    render(
      <MarkdownRenderer
        content={[
          "[HTTPS Docs](https://example.com/docs)",
          "[HTTP Docs](http://example.com/http)",
          "[Email Us](mailto:team@example.com)",
          "[Jump](#overview)",
          "[Guide](/docs/guide)",
        ].join(" ")}
      />,
    );

    const httpsLink = screen.getByRole("link", {
      name: "HTTPS Docs (opens in a new tab)",
    });
    expect(httpsLink.getAttribute("href")).toBe("https://example.com/docs");
    expect(httpsLink.getAttribute("target")).toBe("_blank");
    expect(httpsLink.getAttribute("rel")).toBe("noopener noreferrer");

    const httpLink = screen.getByRole("link", {
      name: "HTTP Docs (opens in a new tab)",
    });
    expect(httpLink.getAttribute("href")).toBe("http://example.com/http");
    expect(httpLink.getAttribute("target")).toBe("_blank");
    expect(httpLink.getAttribute("rel")).toBe("noopener noreferrer");

    for (const [label, expectedHref] of [
      ["Email Us", "mailto:team@example.com"],
      ["Jump", "#overview"],
      ["Guide", "/docs/guide"],
    ] as const) {
      const link = screen.getByRole("link", { name: label });
      expect(link.getAttribute("href")).toBe(expectedHref);
      expect(link.getAttribute("target")).toBeNull();
      expect(link.getAttribute("rel")).toBeNull();
      expect(link.textContent).not.toContain("opens in a new tab");
    }
  });

  it("renders zero dangerous elements for raw HTML payloads", () => {
    const rawHtmlPayload = [
      "<script>window.__pwned = true;</script>",
      '<img src="https://evil.example/x.png" onerror="window.__pwned = true" />',
      '<svg onload="window.__pwned = true"><circle r="10" /></svg>',
      '<iframe src="https://evil.example/embed"></iframe>',
    ].join("\n\n");

    const { container } = render(<MarkdownRenderer content={rawHtmlPayload} />);

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("neutralizes markdown images to prevent outbound tracking requests", () => {
    const { container } = render(
      <MarkdownRenderer
        content={[
          "![tracker pixel](https://evil.example/p.png)",
          "![](https://evil.example/blank.gif)",
        ].join("\n\n")}
      />,
    );

    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.textContent).toContain("[Image: tracker pixel]");
    expect(container.textContent).toContain("[Image omitted]");
  });

  it("remaps markdown headings sequentially from h4 without skipping levels, ignoring fenced code comments", () => {
    const { container, rerender } = render(
      <MarkdownRenderer
        content={[
          "# Top Level",
          "## Second Level",
          "### Third Level",
          "#### Fourth Level",
          "##### Fifth Level",
          "###### Sixth Level",
        ].join("\n\n")}
      />,
    );

    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("h2")).toBeNull();
    expect(container.querySelector("h3")).toBeNull();

    expect(
      screen.getByRole("heading", { level: 4, name: "Top Level" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 5, name: "Second Level" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 6, name: "Third Level" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 6, name: "Fourth Level" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 6, name: "Fifth Level" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 6, name: "Sixth Level" }),
    ).toBeDefined();

    // Fenced code `# comments` must not suppress promotion of real `###` headings to h4
    rerender(
      <MarkdownRenderer
        content={[
          "```bash",
          "# this is a shell comment, not an h1",
          "echo ok",
          "```",
          "",
          "### Quick Steps",
          "#### Detail",
        ].join("\n")}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 4, name: "Quick Steps" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 5, name: "Detail" }),
    ).toBeDefined();

    // Messages whose shallowest heading is #### still map to h4 under agent h3
    rerender(
      <MarkdownRenderer
        content={["#### Deep Start", "##### Deeper Sub"].join("\n\n")}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 4, name: "Deep Start" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 5, name: "Deeper Sub" }),
    ).toBeDefined();
  });
});

describe("AgentAvatar prototype-safe lookups and WCAG 1.4.11 bar contrast", () => {
  it("handles Object.prototype keys and empty strings without throwing or returning functions", () => {
    const untrustedKeys = [
      "__proto__",
      "constructor",
      "toString",
      "valueOf",
      "hasOwnProperty",
      "",
    ];

    for (const key of untrustedKeys) {
      expect(getAgentColors(key, key)).toEqual(DEFAULT_AGENT_COLORS);
      const monogram = getAgentMonogram(key);
      expect(typeof monogram).toBe("string");
      expect(monogram.length).toBeGreaterThan(0);

      const { container, unmount } = render(
        <AgentAvatar name={key} role={key} />,
      );
      expect(container.textContent).toBe(monogram);
      unmount();
    }
  });

  it("uses >= 3:1 contrast bar colors across default, role, and agent-name palettes", () => {
    expect(DEFAULT_AGENT_COLORS.bar).toBe("bg-slate-500");

    const rolesAndNames: Array<[string, string | undefined]> = [
      ["router", "router"],
      ["specialist", "billing"],
      ["specialist", "technical"],
      ["specialist", "general"],
      ["research expert", "researcher"],
      ["content writer", "writer"],
      ["editor", "editor"],
      ["reviewer", "supervisor"],
      ["debater", "bull"],
      ["debater", "bear"],
      ["judge", "judge"],
      ["splitter", "splitter"],
      ["mapper", "mapper-1"],
      ["mapper", "mapper-2"],
      ["mapper", "mapper-3"],
      ["mapper", "mapper-4"],
      ["reducer", "reducer"],
      ["content critic", "critic"],
      ["unknown", "unknown"],
    ];

    for (const [role, name] of rolesAndNames) {
      const { bar } = getAgentColors(role, name);
      expect(bar).not.toMatch(/bg-slate-400/);
      expect(bar).not.toMatch(/bg-(?!slate)[a-z]+-500$/);
      if (bar.includes("amber")) {
        expect(bar).toBe("bg-amber-700");
      }
    }
  });
});

describe("trace-export sanitization and Blob lifecycle", () => {
  it("sanitizes path traversal, backslashes, control/bidi chars, unicode-only inputs, and long filenames", () => {
    expect(buildExportFilename("../../etc/passwd", "json")).toBe(
      "etc-passwd-trace.json",
    );
    expect(buildExportFilename("..\\..\\windows\\system32", "md")).toBe(
      "windows-system32-trace.md",
    );
    expect(buildExportFilename("router\x00\r\n\u202Eevil", "json")).toBe(
      "routerevil-trace.json",
    );
    expect(buildExportFilename("🎉日本語🔥", "md")).toBe("trace-trace.md");

    const longFilename = buildExportFilename("a".repeat(300), "json");
    expect(longFilename.length).toBeLessThanOrEqual(80);
    expect(longFilename.endsWith("-trace.json")).toBe(true);

    expect(sanitizeFilename("../../../secret/file\x00\u202E.json")).toBe(
      "secret-file.json",
    );
    expect(sanitizeFilename("...".repeat(5), "fallback")).toBe("fallback");
    const longSanitized = sanitizeFilename(`${"x".repeat(300)}.md`);
    expect(longSanitized.length).toBeLessThanOrEqual(80);
    expect(longSanitized.endsWith(".md")).toBe(true);
  });

  it("revokes Blob URL after 2000ms on success and immediately cleans up on click() or appendChild() errors", () => {
    vi.useFakeTimers();

    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-trace-url");
    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    // Normal download success path
    downloadTextFile("../router\x00-trace.json", '{"ok":true}', "application/json");
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector("a[download]")).toBeNull();
    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1999);
    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:mock-trace-url");

    // click() failure -> revokes immediately, removes anchor, does not schedule second revoke
    revokeObjectUrlSpy.mockClear();
    clickSpy.mockImplementationOnce(() => {
      throw new Error("Simulated click failure");
    });

    expect(() =>
      downloadTextFile("router-trace.json", "{}", "application/json"),
    ).toThrow("Simulated click failure");
    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector("a[download]")).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);

    // appendChild() failure -> revokes immediately without leaking URL
    revokeObjectUrlSpy.mockClear();
    vi.spyOn(document.body, "appendChild").mockImplementationOnce(() => {
      throw new Error("Simulated DOM append failure");
    });

    expect(() =>
      downloadTextFile("router-trace.md", "# trace", "text/markdown"),
    ).toThrow("Simulated DOM append failure");
    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);
  });

  it("neutralizes HTML tags, standalone CR, control/bidi chars, and multiline exportedAt in Markdown export", () => {
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: {
          type: "agent_start",
          agent: "bot<script>\x00\u202E",
          role: "role\rline2<b>bold</b>",
        },
      },
      {
        index: 1,
        elapsedMs: 100,
        event: {
          type: "handoff",
          from: "a<img src=x>",
          to: "b\u2066target",
          reason: "reason\r## Injected\x07",
        },
      },
      {
        index: 2,
        elapsedMs: 150,
        event: {
          type: "agent_end",
          agent: "bot<script>\x00\u202E",
          durationMs: 150,
          usage: { inputTokens: 20, outputTokens: 10 },
        },
      },
    ];

    const summary = analyzeRecordedEvents(events, {
      pattern: "router",
      label: "Test <script>alert(1)</script>\r\u202Elabel",
      prompt: "Prompt\r## Bad Heading\x00<iframe src=x>",
    });

    const md = buildTraceMarkdownExport(summary, {
      mode: "live",
      exportedAt: "2026-12-25T00:00:00Z\n## Forged Section\r<script>x</script>",
    });

    expect(md).not.toContain("<script>");
    expect(md).not.toContain("<iframe");
    expect(md).not.toContain("<img");
    expect(md).not.toContain("\x00");
    expect(md).not.toContain("\x07");
    expect(md).not.toContain("\u202E");
    expect(md).not.toContain("\u2066");
    expect(md).not.toContain("\r");
    expect(md).not.toMatch(/^## Forged Section$/m);
    expect(md).not.toMatch(/^## Injected$/m);
    expect(md).not.toMatch(/^## Bad Heading$/m);
    expect(md).toContain("&lt;script&gt;");
    expect(md).toContain("role line2&lt;b&gt;bold&lt;/b&gt;");
  });
});
