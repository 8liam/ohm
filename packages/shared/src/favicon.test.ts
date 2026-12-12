import { describe, expect, it } from "@effect/vitest";

import { toolActivityFaviconUrl } from "./favicon.ts";

describe("toolActivityFaviconUrl", () => {
  it("loads no icon from the internet, only inline icons and local pages' own", () => {
    expect(toolActivityFaviconUrl({ pageUrl: "https://example.com/docs/page?q=1" }, "light")).toBe(
      null,
    );
    expect(
      toolActivityFaviconUrl(
        { pageUrl: "https://example.com", faviconUrl: "https://example.com/icon.png" },
        "light",
      ),
    ).toBe(null);
    expect(toolActivityFaviconUrl({ pageUrl: "http://localhost:5173/app" }, "light")).toBe(
      "http://localhost:5173/favicon.ico",
    );
    expect(
      toolActivityFaviconUrl(
        { pageUrl: "https://example.com", faviconUrlDark: "data:image/png;base64,AA==" },
        "dark",
      ),
    ).toBe("data:image/png;base64,AA==");
  });
});
