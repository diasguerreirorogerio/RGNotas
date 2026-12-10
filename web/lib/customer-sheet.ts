import type { SavedCustomer } from "@/lib/types";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";

/** The header the API reads; an exported list can be edited and sent back as it is. */
export const CUSTOMER_SHEET_HEADER = ["documento", "nome", "email", "logradouro", "numero", "complemento", "bairro", "cep", "cidade", "codigoMunicipio", "uf", "indicadorIe", "inscricaoEstadual"] as const;

function xlsxBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: XLSX_MIME });
}

/** The template: the header and two example rows (a company with the NF-e address, a person with only the name). */
export function customerTemplateXlsx(): Blob {
  const company = ["11.222.333/0001-81", "Comércio Exemplo Ltda", "financeiro@exemplo.com.br", "Av. Paulista", "1000", "Sala 10", "Bela Vista", "01310-100", "São Paulo", "3550308", "SP", "9", ""];
  const person = ["529.982.247-25", "Maria Exemplo", "", "", "", "", "", "", "", "", "", "", ""];
  return xlsxBlob(buildXlsx([{ name: "Clientes", rows: [[...CUSTOMER_SHEET_HEADER], company, person] }]));
}

/** The saved customers, in the same columns as the template. Documents and CEP stay text so no zero is lost. */
export function customerListXlsx(customers: SavedCustomer[]): Blob {
  const rows = customers.map((c) => [
    c.taxId, c.name, c.email ?? "",
    c.address?.street ?? "", c.address?.number ?? "", c.address?.complement ?? "", c.address?.district ?? "", c.address?.zip ?? "",
    c.address?.city ?? "", c.address?.cityCode ?? "", c.address?.state ?? "",
    c.indIeDest ? String(c.indIeDest) : "", c.stateRegistration ?? "",
  ]);
  return xlsxBlob(buildXlsx([{ name: "Clientes", rows: [[...CUSTOMER_SHEET_HEADER], ...rows] }]));
}
