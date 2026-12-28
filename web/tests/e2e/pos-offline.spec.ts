import { expect, test, type Page } from "@playwright/test";
import { company, session } from "../fixtures";

const product = { id: "prod-1", companyId: "company-1", description: "Café 500g", code: "CAF500", gtin: null, ncm: "09012100", cest: null, cfop: "5102", unit: "UN", unitPrice: 25, csosn: "102", origin: 0, stockQuantity: null, stockMin: null, costPrice: null, createdAt: "2026-10-09T12:00:00.000Z" };
const permissions = [...session.context.permissions, "nfe.documents.view", "nfe.documents.issue"];
const accepted = { id: "nfce-1", status: "authorized", model: 65, series: 1, number: 7, accessKey: "52261212345678000195650010000000071000000070" };

/** The quick sale's API, with the NFC-e POSTs counted by idempotency key. */
async function mockApi(page: Page) {
  const issued: string[] = [];
  await page.route("**/api/proxy/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/proxy/v1", "");
    const method = request.method();
    const json = (value: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/auth/session") return json({ data: { ...session, permissions, context: { ...session.context, permissions } } });
    if (path === "/companies") return json({ data: [{ ...company, status: "ready" }] });
    if (path === "/companies/company-1/service-favorites") return json({ data: [product] });
    if (path === "/invoices" && method === "POST") {
      issued.push(request.headers()["idempotency-key"] ?? "");
      return json({ data: accepted }, 202);
    }
    if (path === "/invoices/nfce-1") return json({ data: { ...accepted, items: [], totals: { vNF: "25.00" } } });
    if (path === "/companies/company-1/cash-sessions/current") return json({ data: null });
    if (path === "/billing/plan") return json({ data: { plan: { slug: "free", name: "Free", monthly_price_cents: 0 }, usage: { credits_used: 1, credits_reserved: 0, credits_remaining: 99, monthly_allowance: 100, daily_usage: 1, daily_limit: 10, active_companies: 1, max_active_companies: 1, period_start: "2026-10-01T00:00:00Z", period_end: "2026-11-01T00:00:00Z" } } });
    if (path === "/status" || path === "/fiscal-portal/status") return json({ data: null });
    if (method === "GET") return json({ data: [] });
    return json({ data: {} });
  });
  return { issued };
}

test("the quick sale keeps the cart without internet and issues once when it is back", async ({ page, context }) => {
  const api = await mockApi(page);
  await page.goto("/app/pos");
  const search = page.getByRole("combobox", { name: /^(Produto|Product)$/ });
  await expect(search).toBeVisible();
  // The catalog was kept on the device while online.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("rgnotas.pos.cache.products:")))).toBe(true);

  await context.setOffline(true);
  await expect(page.getByTestId("pos-offline")).toBeVisible();
  await search.fill("CAF500");
  await search.press("Enter");
  await expect(page.getByText("Café 500g").first()).toBeVisible();
  const issue = page.getByRole("button", { name: /Waiting for the internet|Aguardando a internet/ });
  await expect(issue).toBeDisabled();

  // A reload while offline is not possible, but the cart is already kept on the device.
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("rgnotas.pos.cache.cart:")));
  expect(kept).toHaveLength(1);

  await context.setOffline(false);
  await expect(page.getByTestId("pos-offline")).toHaveCount(0);
  const send = page.getByRole("button", { name: /^(Issue|Emitir) NFC-e/ });
  await expect(send).toBeEnabled();
  await send.click();
  await expect.poll(() => api.issued.length).toBe(1);
  expect(api.issued[0]).not.toBe("");
});
