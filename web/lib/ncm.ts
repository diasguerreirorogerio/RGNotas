import { request, query } from "./api";

export interface NcmEntry { code: string; description: string; heading: string | null; validFrom: string | null; validTo: string | null }
export type NcmSearch = { status: "ok"; source: "siscomex" | "ibpt" | null; updatedAt: string | null; items: NcmEntry[] } | { status: "unavailable"; items: [] };
export type NcmCheck = { status: "valid" | "expired"; entry: NcmEntry } | { status: "not_found" | "unavailable" };

interface Envelope<T> { data: T }

/** The NCM table of RGNotas: search by code or words, and the check of one code. */
export const ncm = {
  search: async (q: string, signal?: AbortSignal) => (await request<Envelope<NcmSearch>>(`/ncm${query({ q, limit: 8 })}`, { signal })).data,
  check: async (code: string, signal?: AbortSignal) => (await request<Envelope<NcmCheck>>(`/ncm/${encodeURIComponent(code)}`, { signal })).data,
};

/** "2026-03-31" → "31/03/2026". */
export const brDay = (iso: string) => iso.split("-").reverse().join("/");
