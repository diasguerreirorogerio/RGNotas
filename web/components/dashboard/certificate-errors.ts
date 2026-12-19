import { ApiError } from "@/lib/api";
import { errorCodeKey } from "@/lib/api-errors";

/** Largest .p12/.pfx the API takes. */
export const MAX_CERTIFICATE_BYTES = 50 * 1024;

export function friendlyCertificateError(cause: unknown, t: (key: string) => string, apiError: (error: unknown, fallback: string) => string): string {
  if (cause instanceof ApiError) {
    const message = cause.message.toLowerCase();
    const code = cause.code ? errorCodeKey(cause.code) : "";
    if (cause.status === 413) return t("certErr.tooLarge");
    if (code === "certificate_tax_id_mismatch") return t("certErr.mismatch");
    if (code === "certificate_expired") return t("certErr.expired");
    if (code === "certificate_without_cnpj") return t("certErr.withoutCnpj");
    if (message.includes("does not match")) return t("certErr.mismatch");
    if (message.includes("expired")) return t("certErr.expired");
    if (message.includes("not yet valid")) return t("certErr.notYetValid");
    if (message.includes("invalid") || message.includes("password") || message.includes("pkcs")) return t("certErr.invalid");
  }
  return apiError(cause, t("failed"));
}
