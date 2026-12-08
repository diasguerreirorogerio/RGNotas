// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), revoke: vi.fn(), revokeOthers: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const real = await original<typeof import("@/lib/api")>();
  return { ...real, sessionDevices: { list: mocks.list, revoke: mocks.revoke, revokeOthers: mocks.revokeOthers } };
});
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));

import { SessionsCard } from "@/components/settings/sessions-card";
import { ApiError } from "@/lib/api";

const at = "2026-03-04T15:30:00Z";
const device = (id: string, extra: object = {}) => ({ id, browser: "Chrome", os: "Windows", mobile: false, loginMethod: "magic-link", ipPrefix: "187.12.34.x", createdAt: at, lastSeenAt: at, expiresAt: at, current: false, ...extra });
const wrap = () => render(<NextIntlClientProvider locale="en" messages={messages}><SessionsCard /></NextIntlClientProvider>);

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("Settings: sessions and devices", () => {
  it("lists the devices with this one marked and ends another", async () => {
    mocks.list.mockResolvedValueOnce([device("s1", { current: true, browser: "Safari", os: "iOS", mobile: true }), device("s2", { loginMethod: "oauth-google" })]).mockResolvedValue([device("s1", { current: true })]);
    mocks.revoke.mockResolvedValue({ revoked: true });
    wrap();
    const list = await screen.findByTestId("session-list");
    expect(within(list).getByText("Safari on iOS")).toBeTruthy();
    expect(within(list).getByText("This device")).toBeTruthy();
    expect(within(list).getByText(/Google · Network 187\.12\.34\.x/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /End the session/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "End the session on Chrome on Windows" }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith("s2"));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Session ended."));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Sign out of all other devices" })).toBeNull());
  });

  it("signs out of all the other devices", async () => {
    mocks.list.mockResolvedValue([device("s1", { current: true }), device("s2"), device("s3")]);
    mocks.revokeOthers.mockResolvedValue({ revoked: 2 });
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Sign out of all other devices" }));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("2 sessions ended."));
  });

  it("shows the API error when ending fails", async () => {
    mocks.list.mockResolvedValue([device("s1", { current: true }), device("s2")]);
    mocks.revoke.mockRejectedValue(new ApiError(404, "x", "ERROR_SESSION_NOT_FOUND"));
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: /End the session/ }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("That session has already ended."));
  });

  it("stays hidden in a borrowed session", async () => {
    mocks.list.mockRejectedValue(new ApiError(403, "x", "ERROR_SESSIONS_OWN_SESSION_REQUIRED"));
    const { container } = wrap();
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector("section")).toBeNull());
  });
});
