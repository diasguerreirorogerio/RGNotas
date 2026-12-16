// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import MembersPage from "@/app/(dashboard)/app/members/page";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), invite: vi.fn(), pending: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  members: { list: mocks.list, invite: mocks.invite, remove: vi.fn() },
  invitations: { list: mocks.pending, resend: vi.fn(), revoke: vi.fn() },
}));

const tm = messages.Members;
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function renderPage() {
  return render(<NextIntlClientProvider locale="en" messages={messages}><MembersPage /></NextIntlClientProvider>);
}

describe("Members → Contador", () => {
  it("shows the role names instead of the stored codes", async () => {
    mocks.list.mockResolvedValue({ items: [{ id: "m-1", email: "ana@example.com", name: "Ana", role: "accountant", createdAt: "2026-12-01T10:00:00Z" }], hasMore: false, nextCursor: null });
    mocks.pending.mockResolvedValue([]);
    renderPage();
    expect((await screen.findAllByText(tm.roles.accountant.label)).length).toBeGreaterThan(0);
    expect(screen.queryByText("accountant")).toBeNull();
  });

  it("invites an accountant", async () => {
    mocks.list.mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    mocks.pending.mockResolvedValue([]);
    mocks.invite.mockResolvedValue({ id: "i-1", email: "contador@example.com", name: "Contador", role: "accountant", expiresAt: "2026-12-23T10:00:00Z", createdAt: "2026-12-16T10:00:00Z" });
    renderPage();
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: new RegExp(tm.invite) })[0]);
    expect(screen.getByText(tm.roles.accountant.desc)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(tm.modal.fullNamePlaceholder), { target: { value: "Contador" } });
    fireEvent.change(screen.getByPlaceholderText(tm.modal.emailPlaceholder), { target: { value: "contador@example.com" } });
    fireEvent.click(screen.getByDisplayValue("accountant"));
    fireEvent.click(screen.getByRole("button", { name: tm.modal.sendInvite }));
    await waitFor(() => expect(mocks.invite).toHaveBeenCalledWith({ name: "Contador", email: "contador@example.com", role: "accountant" }));
    expect(await screen.findByText("Invitation sent to contador@example.com with the Accountant role.")).toBeTruthy();
  });
});
