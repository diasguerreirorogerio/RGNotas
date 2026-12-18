import type { ProductFavorite } from "@/lib/types";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";

/** The header the API reads; an exported catalog can be edited and sent back as it is. */
export const PRODUCT_SHEET_HEADER = ["descricao", "codigo", "gtin", "ncm", "cest", "cfop", "unidade", "preco", "csosn", "origem", "custo"] as const;

function xlsxBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: XLSX_MIME });
}

/** The template: the header and one example row the person replaces. */
export function productTemplateXlsx(): Blob {
  const example = ["Camiseta de algodão", "CAM-001", "", "61091000", "", "5102", "UN", 49.9, "102", 0, 30];
  return xlsxBlob(buildXlsx([{ name: "Produtos", rows: [[...PRODUCT_SHEET_HEADER], example] }]));
}

/** The saved catalog of one company, in the same columns as the template. */
export function productCatalogXlsx(products: ProductFavorite[]): Blob {
  const rows = products.map((p) => [p.description, p.code || "", p.gtin ?? "", p.ncm, p.cest ?? "", p.cfop ?? "", p.unit, p.unitPrice, p.csosn ?? "", p.origin ?? "", p.costPrice ?? ""]);
  return xlsxBlob(buildXlsx([{ name: "Produtos", rows: [[...PRODUCT_SHEET_HEADER], ...rows] }]));
}
