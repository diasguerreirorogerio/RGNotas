import { BRAND_BLUE, BRAND_BLUE_ON_LIGHT, RGNotasLogo, RGNotasWordmark } from "@/components/ui/rgnotas-logo";
import type { Metadata } from "next";
import { pageMetadata, seoLocale } from "@/lib/seo";

const BRAND_COPY = {
  pt: {
    title: "Identidade visual",
    description: "Marca, cores e tipografia da RGNotas, da família RGConnect: o logotipo, o monograma e como usar a identidade visual.",
  },
  en: {
    title: "Brand guidelines",
    description: "The RGNotas wordmark, colors and typography, part of the RGConnect family: the logo, the monogram and how to use the brand.",
  },
} as const;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata({ locale, path: "/brand", ...BRAND_COPY[seoLocale(locale)] });
}



const colors = [
  { name: "Azul da marca (fundo escuro)", value: BRAND_BLUE },
  { name: "Azul da marca (fundo claro)", value: BRAND_BLUE_ON_LIGHT },
  { name: "Texto em fundo escuro", value: "#ededec" },
  { name: "Fundo escuro", value: "#0a0a0a" },
];

export default function BrandPage() {
  return (
    <div className="min-h-screen bg-bg text-text font-sans px-4 py-11 sm:px-11 flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <span className="font-mono text-[11px] text-accent tracking-[0.12em]">RGNOTAS · IDENTIDADE VISUAL</span>
        <h1 className="m-0 text-[28px] font-semibold tracking-[-0.028em]">Marca RGNotas</h1>
        <p className="m-0 max-w-[660px] text-[15px] leading-relaxed text-text-3 text-pretty">
          A RGNotas segue a identidade da família RGConnect: um logotipo só tipográfico, com “RG” na cor do texto e o
          nome do produto no azul da marca, em negrito e na fonte do sistema. Onde só cabe um ícone quadrado, use o
          monograma “RG”.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="border border-border rounded-xl bg-surface overflow-hidden">
          <div className="px-5 py-4 border-b border-border-soft text-sm font-medium">Logotipo</div>
          <div className="p-9 flex flex-col items-center gap-8">
            <RGNotasWordmark size={40} />
            <div className="rounded-lg bg-[#ffffff] px-6 py-4">
              <span className="text-[#1d2433]">
                <RGNotasWordmark size={28} variant="black" />
              </span>
            </div>
          </div>
        </div>

        <div className="border border-border rounded-xl bg-surface overflow-hidden">
          <div className="px-5 py-4 border-b border-border-soft text-sm font-medium">Monograma</div>
          <div className="p-9 flex items-center justify-center gap-6">
            <RGNotasLogo size={96} />
            <RGNotasLogo size={48} variant="white" />
            <RGNotasLogo size={32} variant="black" />
          </div>
        </div>
      </div>

      <div className="border border-border rounded-xl bg-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-border-soft text-sm font-medium">Cores</div>
        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {colors.map((c) => (
            <div key={c.value} className="flex items-center gap-3">
              <span className="h-10 w-10 shrink-0 rounded-lg border border-border" style={{ background: c.value }} />
              <span className="flex flex-col">
                <span className="text-[13.5px]">{c.name}</span>
                <span className="font-mono text-[12px] text-text-3">{c.value}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
