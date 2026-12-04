/** What every visitor of the dashboard may know: public, nothing secret. */
export type PlatformStatus = {
  /** Null when there is no banner (or it ended). */
  banner: { message: string; level: 'info' | 'warning' } | null;
  maintenance: { enabled: boolean; message: string | null };
};

/** Admin → Comunicação: the stored settings, with who changed them last. */
export type PlatformCommunicationSettings = {
  banner: {
    message: string | null;
    level: 'info' | 'warning';
    until: string | null;
  };
  maintenance: { enabled: boolean; message: string | null };
  updatedAt: string | null;
  updatedByEmail: string | null;
};

export type PlatformCommunicationPatch = {
  banner?: {
    message: string | null;
    level: 'info' | 'warning';
    until: Date | null;
  };
  maintenance?: { enabled: boolean; message: string | null };
};
