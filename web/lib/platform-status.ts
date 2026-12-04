import { request } from "./api";

/** `GET /v1/status`: the banner and the maintenance mode set in Admin → Comunicação (public). */
export interface PlatformStatus {
  banner: { message: string; level: "info" | "warning" } | null;
  maintenance: { enabled: boolean; message: string | null };
}

export const platformStatus = (signal?: AbortSignal) => request<PlatformStatus>("/status", { signal });
