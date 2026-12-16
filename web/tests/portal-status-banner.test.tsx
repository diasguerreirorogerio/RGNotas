// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatSince,
  PortalStatusBanner,
  sefazPlace,
} from "@/components/dashboard/portal-status-banner";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ status: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fiscalPortal: { status: mocks.status },
}));

afterEach(cleanup);
const renderBanner = (props: { nfse?: boolean; nfe?: boolean } = {}) =>
  render(
    <NextIntlClientProvider locale="pt" messages={messages}>
      <PortalStatusBanner environment="test" {...props} />
    </NextIntlClientProvider>,
  );
const ok = { environment: "test", available: true, since: null, retryAt: null };
const goDown = {
  authority: "nfce-go-2",
  model: 65,
  ufs: ["GO"],
  authorizer: "GO",
  available: false,
  since: null,
};

describe("PortalStatusBanner", () => {
  it("stays silent while the portal is available", async () => {
    mocks.status.mockResolvedValue({
      environment: "test",
      available: true,
      since: null,
      retryAt: null,
    });
    const { container } = renderBanner();
    await vi.waitFor(() => expect(mocks.status).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("says since when the portal stopped answering", async () => {
    mocks.status.mockResolvedValue({
      environment: "test",
      available: false,
      since: new Date().toISOString(),
      retryAt: null,
    });
    renderBanner();
    expect(await screen.findByText(/não responde desde/)).toBeTruthy();
  });

  it("adds the date when the outage did not start today", () => {
    const now = new Date(2026, 10, 27, 10, 0);
    expect(formatSince(new Date(2026, 10, 26, 14, 47), "pt-BR", now)).toBe("26/11 14:47");
    expect(formatSince(new Date(2026, 10, 27, 8, 5), "pt-BR", now)).toBe("08:05");
  });

  it("names the SEFAZ of the account that is down, with the NFC-e contingency hint", async () => {
    mocks.status.mockResolvedValue({
      ...ok,
      sefaz: [
        goDown,
        {
          authority: "nfe-svrs-2",
          model: 55,
          ufs: ["AC", "AL"],
          authorizer: "SVRS",
          available: false,
          since: new Date().toISOString(),
        },
      ],
    });
    renderBanner({ nfe: true });
    expect(await screen.findByText("A SEFAZ GO não está respondendo para a NFC-e.")).toBeTruthy();
    expect(screen.getByText(/contingência off-line/)).toBeTruthy();
    expect(screen.getByText(/A SEFAZ SVRS \(AC, AL\) não responde para a NF-e desde/)).toBeTruthy();
  });

  it("hides the SEFAZ from members without NF-e and the NFS-e portal from members without NFS-e", async () => {
    mocks.status.mockResolvedValue({
      ...ok,
      available: false,
      since: null,
      sefaz: [goDown],
    });
    const { container } = renderBanner({ nfse: false, nfe: false });
    await vi.waitFor(() => expect(mocks.status).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("shows one banner when the trouble is on our side", async () => {
    mocks.status.mockResolvedValue({
      ...ok,
      connection: { state: "no_internet", since: null, ourSide: true },
      sefaz: [goDown],
    });
    renderBanner({ nfe: true });
    expect(await screen.findByText(messages.PortalStatus.ourSideTitle)).toBeTruthy();
    expect(screen.queryByTestId("sefaz-outage")).toBeNull();
  });

  it("names the place by the authority and the account UFs", () => {
    expect(sefazPlace({ authorizer: "GO", ufs: ["GO"] })).toBe("GO");
    expect(sefazPlace({ authorizer: "SVRS", ufs: ["AC", "AL"] })).toBe("SVRS (AC, AL)");
  });
});
