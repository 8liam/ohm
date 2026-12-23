import { describe, expect, it } from "vite-plus/test";
import { isServerNetworkAccessible } from "./ConnectionsSettings.logic";

describe("isServerNetworkAccessible", () => {
  it.each([
    { authPolicy: "remote-reachable", expected: true },
    { authPolicy: "loopback-browser", expected: false },
  ] as const)("$authPolicy", (row) => {
    expect(isServerNetworkAccessible(row)).toBe(row.expected);
  });
});
