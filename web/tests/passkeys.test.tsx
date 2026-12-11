// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({
  supported: true, query: "mode=login",
  list: vi.fn(), registerOptions: vi.fn(), register: vi.fn(), rename: vi.fn(), remove: vi.fn(),
  startRegistration: vi.fn(), signIn: vi.fn(), replace: vi.fn(), success: vi.fn(), error: vi.fn(),
}));
vi.mock("@simplewebauthn/browser", () => ({ browserSupportsWebAuthn: () => mocks.supported, startRegistration: mocks.startRegistration, startAuthentication: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const real = await original<typeof import("@/lib/api")>();
  return {
    ...real,
    auth: { ...real.auth, oauthProviders: vi.fn().mockResolvedValue({ google: false, github: false }) },
    passkeys: { list: mocks.list, registerOptions: mocks.registerOptions, register: mocks.register, rename: mocks.rename, remove: mocks.remove },
  };
});
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ verifyCode: vi.fn(), verifyTwoFactor: vi.fn(), signInWithPasskey: mocks.signIn, refreshSession: vi.fn(), isAuthenticated: false }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.query), useRouter: () => ({ replace: mocks.replace }) }));

import LoginPage from "@/app/(dashboard)/(auth)/login/page";
import { PasskeysCard } from "@/components/settings/passkeys-card";
import { ApiError } from "@/lib/api";

const wrap = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);
const key = (id: string, extra: object = {}) => ({ id, name: "Chrome on Mac", synced: false, createdAt: "2026-03-04T15:30:00Z", lastUsedAt: null, ...extra });
const notAllowed = () => Object.assign(new Error("closed"), { name: "NotAllowedError" });

beforeEach(() => { vi.clearAllMocks(); mocks.supported = true; mocks.query = "mode=login"; });
afterEach(cleanup);

describe("Settings: passkeys", () => {
  it("adds a passkey through the browser prompt", async () => {
    mocks.list.mockResolvedValueOnce([]).mockResolvedValue([key("p1", { synced: true })]);
    mocks.registerOptions.mockResolvedValue({ challengeId: "c1", options: { challenge: "x" } });
    mocks.startRegistration.mockResolvedValue({ id: "cred" });
    mocks.register.mockResolvedValue(key("p1"));
    wrap(<PasskeysCard />);
    expect(await screen.findByText("No passkeys yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a passkey" }));
    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith("c1", { id: "cred" }));
    expect(mocks.startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: "x" } });
    expect(await screen.findByText("Synced")).toBeTruthy();
    expect(mocks.success).toHaveBeenCalledWith("Passkey added.");
  });

  it("stays quiet when the person closes the prompt", async () => {
    mocks.list.mockResolvedValue([]);
    mocks.registerOptions.mockResolvedValue({ challengeId: "c1", options: {} });
    mocks.startRegistration.mockRejectedValue(notAllowed());
    wrap(<PasskeysCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));
    await waitFor(() => expect(mocks.startRegistration).toHaveBeenCalled());
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("renames and removes after confirming", async () => {
    mocks.list.mockResolvedValue([key("p1")]);
    mocks.rename.mockResolvedValue(key("p1", { name: "Phone" }));
    mocks.remove.mockResolvedValue(undefined);
    wrap(<PasskeysCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Passkey name"), { target: { value: " Phone " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.rename).toHaveBeenCalledWith("p1", "Phone"));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(screen.getByText("Remove this passkey?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("p1"));
  });

  it("blocks adding at the limit", async () => {
    mocks.list.mockResolvedValue(Array.from({ length: 10 }, (_, i) => key(`p${i}`)));
    wrap(<PasskeysCard />);
    expect(((await screen.findByRole("button", { name: "Add a passkey" })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/limit of 10 passkeys/)).toBeTruthy();
  });

  it("hides for borrowed sessions such as view as the customer", async () => {
    mocks.list.mockRejectedValue(new ApiError(403, "x", "PASSKEY_SESSION_REQUIRED"));
    const { container } = wrap(<PasskeysCard />);
    await waitFor(() => expect(container.querySelector("section")).toBeNull());
  });
});

describe("login: passkey", () => {
  it("signs in and goes to the panel", async () => {
    mocks.signIn.mockResolvedValue({ expiresAt: "x", isNewUser: false, csrfToken: "t", next: null });
    wrap(<LoginPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/app"));
    expect(mocks.signIn).toHaveBeenCalledWith(undefined);
  });

  it("asks for the authenticator app when the admin has none yet", async () => {
    mocks.signIn.mockResolvedValue({ twoFactorRequired: true, setupRequired: true, expiresAt: "x" });
    wrap(<LoginPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalled());
    expect(mocks.replace).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Sign in with a passkey" })).toBeNull());
  });

  it("explains an unknown passkey and ignores a closed prompt", async () => {
    mocks.signIn.mockRejectedValueOnce(notAllowed()).mockRejectedValueOnce(new ApiError(401, "x", "PASSKEY_INVALID"));
    wrap(<LoginPage />);
    const button = await screen.findByRole("button", { name: "Sign in with a passkey" });
    fireEvent.click(button);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(/Could not sign in with this passkey/)).toBeTruthy();
  });

  it("is hidden where the browser has no passkeys and on sign-up", async () => {
    mocks.supported = false;
    wrap(<LoginPage />);
    await screen.findByPlaceholderText(/email/i);
    expect(screen.queryByRole("button", { name: "Sign in with a passkey" })).toBeNull();
    cleanup();
    mocks.supported = true; mocks.query = "mode=signup";
    wrap(<LoginPage />);
    await screen.findByPlaceholderText(/email/i);
    expect(screen.queryByRole("button", { name: "Sign in with a passkey" })).toBeNull();
  });
});
