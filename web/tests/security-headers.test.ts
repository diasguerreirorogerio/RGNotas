import { describe, expect, it } from "vitest";
import nextConfig, { securityHeaders } from "../next.config";

const header = (key: string) => securityHeaders.find((h) => h.key === key)?.value;

describe("security headers on the site", () => {
  it("apply to every path, including the login and the agent consent screen", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((rule) => rule.source === "/:path*");
    expect(all?.headers).toEqual(securityHeaders);
  });

  it("forbid framing, force HTTPS and stop MIME sniffing", () => {
    expect(header("X-Frame-Options")).toBe("DENY");
    expect(header("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(header("Strict-Transport-Security")).toMatch(/^max-age=31536000/);
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("lets only the site itself use the camera (barcodes), and nothing uses the microphone, location or payment", () => {
    expect(header("Permissions-Policy")).toBe("camera=(self), microphone=(), geolocation=(), payment=()");
  });

  it("does not announce the framework", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
