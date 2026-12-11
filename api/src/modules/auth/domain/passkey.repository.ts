/** A passkey (WebAuthn credential) of a user: only its public key is kept. */
export interface Passkey {
  id: string;
  authUserId: string;
  /** base64url, as the browser reports it. */
  credentialId: string;
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: string[];
  deviceType: 'singleDevice' | 'multiDevice';
  /** Synced by the password manager (iCloud Keychain, Google Password Manager...). */
  backedUp: boolean;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

export type PasskeyChallengePurpose = 'register' | 'login';

export interface PasskeyChallenge {
  id: string;
  purpose: PasskeyChallengePurpose;
  challenge: string;
  authUserId: string | null;
  expiresAt: Date;
}

export const IPasskeyRepository = Symbol('IPasskeyRepository');

export interface IPasskeyRepository {
  listForUser(authUserId: string): Promise<Passkey[]>;
  findByCredentialId(credentialId: string): Promise<Passkey | null>;
  create(passkey: Omit<Passkey, 'createdAt' | 'lastUsedAt'>): Promise<Passkey>;
  /** Saves the new signature counter and the time of use. */
  markUsed(id: string, counter: number, at: Date): Promise<void>;
  rename(id: string, authUserId: string, name: string): Promise<Passkey | null>;
  /** The removed passkey, or null when it is not the user's. */
  remove(id: string, authUserId: string): Promise<Passkey | null>;
  saveChallenge(challenge: PasskeyChallenge): Promise<void>;
  /** Reads and deletes the challenge at once: a challenge is used one time. */
  takeChallenge(
    id: string,
    purpose: PasskeyChallengePurpose,
    now: Date,
  ): Promise<PasskeyChallenge | null>;
}
