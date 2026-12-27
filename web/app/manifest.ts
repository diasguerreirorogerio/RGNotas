import type { MetadataRoute } from "next";

/**
 * Web app manifest: lets the dashboard be installed on a phone, tablet or computer
 * ("Adicionar à tela inicial" / "Instalar app"). It opens straight on the dashboard, in its own
 * window without the browser bar, which suits the quick sale (Venda rápida) on a counter tablet.
 *
 * No service worker on purpose: every screen needs live data from the API (notes, SEFAZ status,
 * balances), so an offline cache would only show stale fiscal data. Browsers install the app
 * from the manifest alone. The quick sale keeps working when the internet drops on an open screen
 * (lib/pos-offline.ts): catalog and cart stay in the browser, and the NFC-e goes out when it is back.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "RGNotas",
    short_name: "RGNotas",
    description: "Emissão de NFS-e, NF-e e NFC-e, venda rápida e contas a receber.",
    lang: "pt-BR",
    dir: "ltr",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
    shortcuts: [
      { name: "Venda rápida", short_name: "Venda", url: "/app/pos", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Nova nota de serviço", short_name: "Nova NFS-e", url: "/app/invoices/new", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Contas a receber", short_name: "A receber", url: "/app/receivables", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
