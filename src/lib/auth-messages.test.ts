import { describe, expect, it } from "vitest";
import { friendlyAuthError, nextFromRedirect, safeNext } from "./auth-messages";

describe("safeNext", () => {
  it("keeps same-site paths", () => expect(safeNext("/r/abc/call")).toBe("/r/abc/call"));
  it("rejects other sites, login loops and junk", () => {
    expect(safeNext("//evil.com")).toBe("/app");
    expect(safeNext("https://evil.com")).toBe("/app");
    expect(safeNext("/login?next=/app")).toBe("/app");
    expect(safeNext(undefined)).toBe("/app");
  });
});

describe("friendlyAuthError", () => {
  it("explains used or expired links", () => {
    expect(friendlyAuthError("Email link is invalid or has expired")).toMatch(/expired or was already used/);
    expect(friendlyAuthError("PKCE code verifier not found in storage")).toMatch(/expired or was already used/);
  });
  it("explains rate limits", () => {
    expect(friendlyAuthError("email rate limit exceeded")).toMatch(/Too many/);
  });
  it("passes other messages through", () => expect(friendlyAuthError("Boom")).toBe("Boom"));
});

describe("nextFromRedirect", () => {
  it("reads next from the redirect URL", () =>
    expect(nextFromRedirect("https://x.app/auth/confirm?next=%2Fr%2F1%2Fcall")).toBe("/r/1/call"));
  it("handles missing or bad input", () => {
    expect(nextFromRedirect(null)).toBeNull();
    expect(nextFromRedirect("https://x.app")).toBeNull();
    expect(nextFromRedirect("not a url")).toBeNull();
  });
});
