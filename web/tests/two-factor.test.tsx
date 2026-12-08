// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({
  query: "",
  replace: vi.fn(),
  verifyCode: vi.fn(),
  verifyTwoFactor: vi.fn(),
  challenge: vi.fn(),
  challengeSetup: vi.fn(),
  magicLinkRequest: vi.fn(),
  status: vi.fn(),
  setup: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  regenerate: vi.fn(),
  reset: vi.fn(),
  toastError: vi.fn(),
  success: vi.fn(),
}));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,AA==") } }));
vi.mock("@/lib/api", async (original) => {
  const real = await original<typeof import("@/lib/api")>();
  return {
    ...real,
    auth: { ...real.auth, oauthProviders: vi.fn().mockResolvedValue({ google: false, github: false }), magicLinkRequest: mocks.magicLinkRequest, twoFactorChallenge: mocks.challenge, twoFactorChallengeSetup: mocks.challengeSetup },
    twoFactor: { status: mocks.status, setup: mocks.setup, enable: mocks.enable, disable: mocks.disable, regenerateRecoveryCodes: mocks.regenerate },
  };
});
vi.mock("@/lib/platform-admin", async (original) => {
  const real = await original<typeof import("@/lib/platform-admin")>();
  return { ...real, platformAdmin: { ...real.platformAdmin, resetTwoFactor: mocks.reset } };
});
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ verifyCode: mocks.verifyCode, verifyTwoFactor: mocks.verifyTwoFactor, refreshSession: vi.fn(), isAuthenticated: false }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: mocks.toastError, success: mocks.success }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ replace: mocks.replace }),
}));

import LoginPage from "@/app/(dashboard)/(auth)/login/page";
import { TwoFactorCard } from "@/components/settings/two-factor-card";
import { TwoFactorReset } from "@/components/admin/two-factor-reset";
import { canSubmitTwoFactorCode, cleanTwoFactorCode, formatSecret, twoFactorErrorKey } from "@/components/two-factor/two-factor-parts";
import { ApiError } from "@/lib/api";

const wrap = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);
const codes = ["aaaaa-bbbbb", "ccccc-ddddd"];
const verified = (extra: object = {}) => ({ expiresAt: "2030-01-01T00:00:00Z", isNewUser: false, csrfToken: "csrf", recoveryCodes: null, next: null, ...extra });

beforeEach(() => { vi.clearAllMocks(); mocks.query = "mode=login"; });
afterEach(cleanup);

describe("two-step helpers", () => {
  it("keep app codes numeric and recovery codes readable", () => {
    expect(cleanTwoFactorCode(" 123 456 ")).toBe("123456");
    expect(cleanTwoFactorCode("ABCDE-12345")).toBe("abcde-12345");
    expect(canSubmitTwoFactorCode("12345")).toBe(false);
    expect(canSubmitTwoFactorCode("123456")).toBe(true);
    expect(canSubmitTwoFactorCode("abcde-12345")).toBe(true);
    expect(formatSecret("ABCDEFGHIJ")).toBe("ABCD EFGH IJ");
  });
  it("map the API codes to the messages", () => {
    expect(twoFactorErrorKey(new ApiError(400, "x", "ERROR_TWO_FACTOR_CODE_INVALID"))).toBe("errors.invalidCode");
    expect(twoFactorErrorKey(new ApiError(401, "x", "ERROR_TWO_FACTOR_TOO_MANY_ATTEMPTS"))).toBe("errors.tooManyAttempts");
    expect(twoFactorErrorKey(new ApiError(401, "x"))).toBe("errors.expired");
    expect(twoFactorErrorKey(new Error("x"))).toBeNull();
  });
});

describe("login: second step", () => {
  it("asks for the app code after the e-mail code and goes on once it is right", async () => {
    mocks.magicLinkRequest.mockResolvedValue({ challengeId: "c1", expiresAt: "2099-01-01T00:00:00Z", resendAvailableAt: "2000-01-01T00:00:00Z" });
    mocks.verifyCode.mockResolvedValue({ twoFactorRequired: true, setupRequired: false, expiresAt: "2099-01-01T00:00:00Z", isNewUser: false });
    mocks.verifyTwoFactor.mockResolvedValue(verified());
    wrap(<LoginPage />);
    fireEvent.change(screen.getByLabelText("your@email.com"), { target: { value: "person@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const emailCode = await screen.findByLabelText("Enter the code", {}, { timeout: 3000 });
    fireEvent.change(emailCode, { target: { value: "111111" } });
    expect(await screen.findByText("Enter the 6-digit code from your authenticator app.", {}, { timeout: 3000 })).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "222333" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/app"));
    expect(mocks.verifyTwoFactor).toHaveBeenCalledWith("222333", expect.any(Function));
  });

  it("returns from a social sign-in, sets up the app and shows the recovery codes before leaving", async () => {
    mocks.query = "step=two-factor";
    mocks.challenge.mockResolvedValue({ expiresAt: "2099-01-01T00:00:00Z", setupRequired: true });
    mocks.challengeSetup.mockResolvedValue({ secret: "ABCDEFGHIJKLMNOP", otpauthUrl: "otpauth://totp/x?secret=ABCDEFGHIJKLMNOP" });
    mocks.verifyTwoFactor.mockResolvedValue(verified({ recoveryCodes: codes, next: "/mcp/authorize?client=a" }));
    wrap(<LoginPage />);
    expect((await screen.findByTestId("two-factor-secret")).textContent).toBe("ABCD EFGH IJKL MNOP");
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByTestId("recovery-codes")).textContent).toContain("aaaaa-bbbbb");
    expect(mocks.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "I saved them, continue" }));
    expect(mocks.replace).toHaveBeenCalledWith("/mcp/authorize?client=a");
  });

  it("offers to start over when the code was wrong too many times", async () => {
    mocks.query = "step=two-factor";
    mocks.challenge.mockResolvedValue({ expiresAt: "2099-01-01T00:00:00Z", setupRequired: false });
    mocks.verifyTwoFactor.mockRejectedValue(new ApiError(401, "x", "ERROR_TWO_FACTOR_TOO_MANY_ATTEMPTS"));
    wrap(<LoginPage />);
    fireEvent.change(await screen.findByLabelText("Verification code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Too many wrong attempts");
    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    expect(await screen.findByLabelText("your@email.com", {}, { timeout: 3000 })).toBeTruthy();
  });
});

describe("Settings: two-step verification", () => {
  it("turns it on with the QR code and shows the recovery codes once", async () => {
    mocks.status.mockResolvedValueOnce({ enabled: false, required: false, enabledAt: null, recoveryCodesLeft: 0 })
      .mockResolvedValue({ enabled: true, required: false, enabledAt: "2026-01-02T00:00:00Z", recoveryCodesLeft: 10 });
    mocks.setup.mockResolvedValue({ secret: "ABCDEFGH", otpauthUrl: "otpauth://totp/x" });
    mocks.enable.mockResolvedValue({ recoveryCodes: codes });
    wrap(<TwoFactorCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on two-step verification" }));
    fireEvent.change(await screen.findByLabelText("6-digit code from the app"), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect((await screen.findByTestId("recovery-codes")).textContent).toContain("ccccc-ddddd");
    expect(mocks.enable).toHaveBeenCalledWith("654321");
    expect(mocks.success).toHaveBeenCalled();
  });

  it("does not offer to turn it off when it is required (admins)", async () => {
    mocks.status.mockResolvedValue({ enabled: true, required: true, enabledAt: "2026-01-02T00:00:00Z", recoveryCodesLeft: 3 });
    wrap(<TwoFactorCard />);
    expect(await screen.findByRole("button", { name: "Generate new recovery codes" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
    expect(screen.getByText(/3 recovery codes left/)).toBeTruthy();
  });

  it("stays hidden in a borrowed session", async () => {
    mocks.status.mockRejectedValue(new ApiError(403, "x", "ERROR_TWO_FACTOR_SESSION_REQUIRED"));
    const { container } = wrap(<TwoFactorCard />);
    await waitFor(() => expect(mocks.status).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector("section")).toBeNull());
  });
});

describe("Admin: remove two-step verification", () => {
  it("asks for a reason and calls the reset", async () => {
    mocks.reset.mockResolvedValue({ removed: true });
    const onReset = vi.fn();
    wrap(<TwoFactorReset userId="u1" enabledAt="2026-01-02T00:00:00Z" onReset={onReset} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove two-step verification" }));
    const confirm = screen.getByRole("button", { name: "Remove" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason (kept in the audit trail)"), { target: { value: "Lost the phone, checked ID" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(onReset).toHaveBeenCalled());
    expect(mocks.reset).toHaveBeenCalledWith("u1", { reason: "Lost the phone, checked ID" });
  });

  it("shows only the state when it is off", () => {
    wrap(<TwoFactorReset userId="u1" enabledAt={null} onReset={vi.fn()} />);
    expect(screen.getByText("Off")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
