// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminUsersPage from "@/app/(dashboard)/app/admin/users/page";
import { AccountNotes } from "@/components/admin/account-notes";
import { AccountSuspension } from "@/components/admin/account-suspension";
import { ApiError } from "@/lib/api";
import { CLOUD_DEFAULT_CONFIG } from "@/lib/deployment-config";
import { DeploymentConfigProvider } from "@/lib/deployment-config-context";
import type { PlatformUserRow, PlatformWorkspace } from "@/lib/platform-admin";
import { usersCsv } from "@/lib/users-csv";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ users: vi.fn(), suspend: vi.fn(), reactivate: vi.fn(), note: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { users: mocks.users, suspendAccount: mocks.suspend, reactivateAccount: mocks.reactivate, addAccountNote: mocks.note },
}));

const row: PlatformUserRow = { id: "u-1", email: "ana@example.com", name: "Ana", tenantId: "t-1", createdAt: "2026-11-01T12:00:00Z", planSlug: "pro", liveInvoicesThisMonth: 3, avulsoBalance: 0, companiesCount: 1, lastActivityAt: null, suspended: false };
const page = (items: PlatformUserRow[], nextCursor: string | null = null) => ({ items, hasMore: nextCursor !== null, nextCursor });
const tu = messages.Admin.users;
const ts = messages.Admin.suspension;
const tn = messages.Admin.notes;

function wrap(node: React.ReactNode, billingEnabled = true) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DeploymentConfigProvider config={{ ...CLOUD_DEFAULT_CONFIG, billingEnabled }}>{node}</DeploymentConfigProvider>
    </NextIntlClientProvider>,
  );
}
const workspace = (suspension: PlatformWorkspace["suspension"]) => ({ tenantId: "t-1", suspension }) as PlatformWorkspace;

beforeEach(() => { for (const fn of Object.values(mocks)) fn.mockReset(); mocks.users.mockResolvedValue(page([row])); });
afterEach(cleanup);

describe("users CSV", () => {
  it("is ; separated with a BOM, CRLF, quoting and no formulas", () => {
    const csv = usersCsv([{ ...row, name: "=HYPERLINK(\"x\")", suspended: true }, { ...row, id: "u-2", name: "Silva; Ana", planSlug: null }]);
    expect(csv.startsWith("﻿email;nome;cadastro;plano;")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe("ana@example.com;\"'=HYPERLINK(\"\"x\"\")\";2026-11-01T12:00:00Z;pro;3;0;1;;sim;u-1");
    expect(lines[2]).toContain(";\"Silva; Ana\";");
    expect(lines[2]).toContain(";;3;");
    expect(lines[3]).toBe("");
  });
});

describe("Admin users: filters, export and the suspended badge", () => {
  it("loads again with the filter and marks a suspended account", async () => {
    mocks.users.mockResolvedValueOnce(page([row])).mockResolvedValueOnce(page([{ ...row, suspended: true }]));
    wrap(<AdminUsersPage />);
    await screen.findAllByText("ana@example.com");
    const badges = () => screen.queryAllByText(tu.suspended).filter((el) => el.tagName !== "OPTION");
    expect(badges()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(tu.filterLabel), { target: { value: "suspended" } });
    await waitFor(() => expect(badges().length).toBeGreaterThan(0));
    expect(mocks.users).toHaveBeenLastCalledWith({ limit: 50, filter: "suspended" }, expect.anything());
  });

  it("offers the billing filters only when billing is on", async () => {
    wrap(<AdminUsersPage />, false);
    await screen.findAllByText("ana@example.com");
    const options = [...(screen.getByLabelText(tu.filterLabel) as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(["", "no_company", "no_certificate", "inactive_30d", "suspended"]);
  });

  it("exports every page with the current filter", async () => {
    const created: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => { created.push(blob); return "blob:x"; });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      wrap(<AdminUsersPage />);
      await screen.findAllByText("ana@example.com");
      fireEvent.change(screen.getByLabelText(tu.filterLabel), { target: { value: "no_company" } });
      await screen.findAllByText("ana@example.com");
      mocks.users.mockReset();
      mocks.users.mockResolvedValueOnce(page([row], "c2")).mockResolvedValueOnce(page([{ ...row, id: "u-2", email: "bia@example.com" }]));
      fireEvent.click(screen.getByRole("button", { name: tu.export }));
      await waitFor(() => expect(click).toHaveBeenCalledOnce());
      expect(mocks.users.mock.calls.map(([params]) => params)).toEqual([{ limit: 50, filter: "no_company" }, { limit: 50, cursor: "c2", filter: "no_company" }]);
      const text = await created[0].text();
      expect(text).toContain("ana@example.com");
      expect(text).toContain("bia@example.com");
    } finally { click.mockRestore(); vi.unstubAllGlobals(); }
  });

  it("shows why the export failed", async () => {
    wrap(<AdminUsersPage />);
    await screen.findAllByText("ana@example.com");
    mocks.users.mockRejectedValue(new Error("boom"));
    fireEvent.click(screen.getByRole("button", { name: tu.export }));
    expect((await screen.findByRole("alert")).textContent).toBe(tu.exportFailed);
  });
});

describe("account suspension", () => {
  it("asks for a reason before suspending, then reloads", async () => {
    const onChanged = vi.fn();
    mocks.suspend.mockResolvedValue({ suspendedAt: "2026-12-01T00:00:00Z", reason: "fraude" });
    wrap(<AccountSuspension workspace={workspace(null)} onChanged={onChanged} />);
    expect(screen.getByText(ts.active)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: ts.suspend }));
    expect(screen.getByText(ts.suspendHelp)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: ts.confirmSuspend });
    fireEvent.change(screen.getByLabelText(ts.reason), { target: { value: "abc" } });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(ts.reason), { target: { value: "  pagamento contestado  " } });
    fireEvent.click(confirm);
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(mocks.suspend).toHaveBeenCalledWith("t-1", { reason: "pagamento contestado" });
  });

  it("shows since when and why, and reactivates", async () => {
    mocks.reactivate.mockResolvedValue({ suspendedAt: null });
    const onChanged = vi.fn();
    wrap(<AccountSuspension workspace={workspace({ since: "2026-11-30T12:00:00Z", reason: "fraude" })} onChanged={onChanged} />);
    expect(screen.getByText(ts.badge)).toBeTruthy();
    expect(screen.getByText(ts.reasonShown.replace("{reason}", "fraude"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: ts.reactivate }));
    fireEvent.change(screen.getByLabelText(ts.reason), { target: { value: "pagamento ok" } });
    fireEvent.click(screen.getByRole("button", { name: ts.confirmReactivate }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(mocks.reactivate).toHaveBeenCalledWith("t-1", { reason: "pagamento ok" });
  });

  it("keeps the form open with the error when it fails", async () => {
    mocks.suspend.mockRejectedValue(new ApiError(404, "nope", "ERROR_NOT_FOUND"));
    const onChanged = vi.fn();
    wrap(<AccountSuspension workspace={workspace(null)} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button", { name: ts.suspend }));
    fireEvent.change(screen.getByLabelText(ts.reason), { target: { value: "motivo longo" } });
    fireEvent.click(screen.getByRole("button", { name: ts.confirmSuspend }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: ts.confirmSuspend })).toBeTruthy();
  });
});

describe("account notes", () => {
  it("lists the notes and adds a new one on top", async () => {
    mocks.note.mockResolvedValue({ id: "n2", authorEmail: "admin@example.com", body: "ligou no WhatsApp", createdAt: "2026-12-02T10:00:00Z" });
    wrap(<AccountNotes tenantId="t-1" notes={[{ id: "n1", authorEmail: "admin@example.com", body: "primeiro contato", createdAt: "2026-12-01T10:00:00Z" }]} />);
    expect(screen.getByText("primeiro contato")).toBeTruthy();
    const add = screen.getByRole("button", { name: tn.add }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(tn.new), { target: { value: " ligou no WhatsApp " } });
    fireEvent.click(add);
    await screen.findByText("ligou no WhatsApp");
    expect(mocks.note).toHaveBeenCalledWith("t-1", { body: "ligou no WhatsApp" });
    expect(screen.getAllByRole("listitem")[0].textContent).toContain("ligou no WhatsApp");
    expect((screen.getByLabelText(tn.new) as HTMLTextAreaElement).value).toBe("");
  });

  it("shows the empty state", () => {
    wrap(<AccountNotes tenantId="t-1" notes={[]} />);
    expect(screen.getByText(tn.empty)).toBeTruthy();
  });
});
