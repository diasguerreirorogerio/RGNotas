/** The authenticator of one user. Secrets are stored encrypted (AES-256-GCM). */
export interface TwoFactorRecord {
  authUserId: string;
  /** Encrypted base32 secret, set once the user confirmed a first code. */
  secretEncrypted: string | null;
  /** Encrypted secret of a setup not confirmed yet. */
  pendingSecretEncrypted: string | null;
  enabledAt: Date | null;
  /** The last TOTP step accepted: a code is never accepted twice. */
  lastUsedStep: number | null;
  /** SHA-256 of the recovery codes not used yet. */
  recoveryCodeHashes: string[];
}

/** A sign-in that proved the e-mail and still needs the second step. */
export interface TwoFactorChallenge {
  id: string;
  authUserId: string;
  isNewUser: boolean;
  userAgent: string;
  /** Where the dashboard goes after the sign-in. */
  next: string | null;
  /** Encrypted secret shown during a setup required at sign-in (platform admins). */
  setupSecretEncrypted: string | null;
  attempts: number;
  expiresAt: Date;
}

export abstract class ITwoFactorRepository {
  abstract find(authUserId: string): Promise<TwoFactorRecord | null>;
  abstract savePending(
    authUserId: string,
    pendingSecretEncrypted: string,
  ): Promise<void>;
  abstract enable(
    authUserId: string,
    secretEncrypted: string,
    lastUsedStep: number,
    recoveryCodeHashes: string[],
    at: Date,
  ): Promise<void>;
  /** Moves the last used step forward, only if it is still `previous` (two tabs, one code). */
  abstract useStep(
    authUserId: string,
    previous: number | null,
    step: number,
  ): Promise<boolean>;
  /** Removes one recovery code; false when it was already used. */
  abstract useRecoveryCode(authUserId: string, hash: string): Promise<boolean>;
  abstract replaceRecoveryCodes(
    authUserId: string,
    hashes: string[],
  ): Promise<void>;
  abstract remove(authUserId: string): Promise<boolean>;

  abstract createChallenge(
    challenge: TwoFactorChallenge,
    tokenHash: string,
  ): Promise<void>;
  /** An open challenge: not used, not expired. */
  abstract findChallenge(
    tokenHash: string,
    now: Date,
  ): Promise<TwoFactorChallenge | null>;
  abstract setChallengeSetupSecret(
    id: string,
    setupSecretEncrypted: string,
  ): Promise<void>;
  /** Counts one try; false once the challenge is used, expired or out of tries. */
  abstract countAttempt(id: string, max: number, now: Date): Promise<boolean>;
  /** Uses the challenge; false when another request used it first. */
  abstract consumeChallenge(id: string, now: Date): Promise<boolean>;
}
