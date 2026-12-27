"use client";
import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { clearPosCache } from "./pos-offline";
import { posthogConfigured, withPostHog } from "./posthog";
import { startAuthentication } from "@simplewebauthn/browser";
import { ApiError, auth, isTwoFactorPending, onUnauthorized, setCsrfToken, setFiscalEnvironment, getFiscalEnvironment, type PasskeyLoginResult, type SessionPayload, type TwoFactorPending, type TwoFactorVerified } from "./api";

type AuthStatus = "loading" | "authenticated" | "anonymous" | "error";
interface AuthContextType {
  session: SessionPayload | null; status: AuthStatus; error: string | null;
  tenantId: string | null; permissions: string[]; features: { nfeProduction: boolean }; isPlatformAdmin: boolean; profile: SessionPayload["profile"] | null; isLoading: boolean; isAuthenticated: boolean;
  fiscalEnvironment: "test" | "live"; switchFiscalEnvironment: (env: "test" | "live") => void;
  refreshSession: () => Promise<void>;
  /** Resolves to the pending second step when the account asks for the authenticator code, or null once signed in. */
  verifyCode: (email: string, challengeId: string, code: string, onVerified?: (isNewUser: boolean) => void) => Promise<TwoFactorPending | null>;
  /** "Entrar com passkey": the browser asks for the fingerprint, face or PIN; no e-mail, no code. */
  signInWithPasskey: (next?: string) => Promise<TwoFactorPending | PasskeyLoginResult>;
  /** The authenticator (or recovery) code of the sign-in waiting in the two-step cookie. */
  verifyTwoFactor: (code: string, onVerified?: (isNewUser: boolean) => void) => Promise<TwoFactorVerified>;
  logout: () => Promise<void>; switchTenant: (tenantId: string) => Promise<void>;
  can: (permission: string) => boolean;
}
const AuthContext = createContext<AuthContextType | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [fiscalEnvironment, setFiscalEnv] = useState<"test" | "live">("test");
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const transition = useRef(false);
  const identifiedUserId = useRef<string | null>(null);
  /** Whether a session was loaded: a refresh that fails only because the network is down keeps it. */
  const hasSession = useRef(false);
  const clear = useCallback(() => {
    generation.current++; controller.current?.abort();
    if (posthogConfigured) {
      const identified = identifiedUserId.current;
      withPostHog((posthog) => { if (identified || posthog.get_property("$user_id")) posthog.reset(); });
    }
    identifiedUserId.current = null;
    hasSession.current = false;
    clearPosCache();
    setCsrfToken(null); setSession(null); setStatus("anonymous"); setError(null);
  }, []);
  const apply = useCallback((value: SessionPayload) => {
    const userId = value.context.authUserId;
    if (posthogConfigured && identifiedUserId.current !== userId) {
      const previous = identifiedUserId.current;
      const role = value.context.role;
      withPostHog((posthog) => {
        const persistedUserId = posthog.get_property("$user_id");
        if (previous || (typeof persistedUserId === "string" && persistedUserId !== userId)) posthog.reset();
        posthog.identify(userId, { role });
      });
      identifiedUserId.current = userId;
    }
    hasSession.current = true;
    setCsrfToken(value.csrfToken); setSession(value); setStatus("authenticated"); setError(null);
  }, []);
  const refreshSession = useCallback(async () => {
    if (transition.current) return;
    const current = ++generation.current;
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    try {
      const value = await auth.session(abort.signal);
      if (generation.current === current) apply(value);
    } catch (cause) {
      if (generation.current !== current || abort.signal.aborted) return;
      if (cause instanceof ApiError && cause.status === 401) { clear(); return; }
      // No connection (status 0) with a session already open: keep the screen as it is, so a counter that
      // loses the internet keeps its sale; the next focus or request checks the session again.
      if (cause instanceof ApiError && cause.status === 0 && hasSession.current) return;
      setError(cause instanceof Error ? cause.message : "Session unavailable"); setStatus("error");
    }
  }, [apply, clear]);
  useEffect(() => {
    // Initialize fiscal environment from localStorage
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after hydration
    setFiscalEnv(getFiscalEnvironment());
    // One-time cleanup of the old identity cache; it is never an auth source.
    try { localStorage.removeItem("rgnotas_user"); sessionStorage.removeItem("rgnotas_user"); } catch {}
    const unsubscribe = onUnauthorized(clear);
    const lifecycle = generation;
    queueMicrotask(() => { void refreshSession(); });
    const onFocus = () => { void refreshSession(); };
    window.addEventListener("focus", onFocus);
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel("rgnotas-session");
      channel.current.onmessage = () => { void refreshSession(); };
    }
    // Sync fiscal environment across tabs
    const onEnvironmentChange = (e: StorageEvent) => {
      if (e.key === "rgnotas_fiscal_environment" && e.newValue) {
        const env = e.newValue as "test" | "live";
        setFiscalEnv(env);
        window.dispatchEvent(new CustomEvent("fiscal-environment-change", { detail: env }));
      }
    };
    window.addEventListener("storage", onEnvironmentChange);
    return () => { lifecycle.current++; controller.current?.abort(); unsubscribe(); window.removeEventListener("focus", onFocus); channel.current?.close(); window.removeEventListener("storage", onEnvironmentChange); };
  }, [clear, refreshSession]);
  const verifyCode = async (email: string, challengeId: string, code: string, onVerified?: (isNewUser: boolean) => void) => {
    if (transition.current) throw new Error("Session update in progress.");
    transition.current = true;
    const current = ++generation.current; controller.current?.abort();
    try {
    const verified = await auth.magicLinkVerify(email, challengeId, code);
    if (current !== generation.current) throw new Error("Session changed. Please try again.");
    if (isTwoFactorPending(verified)) return verified;
    setCsrfToken(verified.csrfToken); onVerified?.(verified.isNewUser);
    await adopt(current);
    return null;
    } finally { transition.current = false; }
  };
  const signInWithPasskey = async (next?: string) => {
    if (transition.current) throw new Error("Session update in progress.");
    transition.current = true;
    const current = ++generation.current; controller.current?.abort();
    try {
    const { challengeId, options } = await auth.passkeyLoginOptions();
    const answer = await startAuthentication({ optionsJSON: options });
    const verified = await auth.passkeyLogin(challengeId, answer, next);
    if (current !== generation.current) throw new Error("Session changed. Please try again.");
    if (isTwoFactorPending(verified)) return verified;
    setCsrfToken(verified.csrfToken);
    await adopt(current);
    return verified;
    } finally { transition.current = false; }
  };
  const verifyTwoFactor = async (code: string, onVerified?: (isNewUser: boolean) => void) => {
    if (transition.current) throw new Error("Session update in progress.");
    transition.current = true;
    const current = ++generation.current; controller.current?.abort();
    try {
    const verified = await auth.twoFactorChallengeVerify(code);
    if (current !== generation.current) throw new Error("Session changed. Please try again.");
    setCsrfToken(verified.csrfToken); onVerified?.(verified.isNewUser);
    await adopt(current);
    return verified;
    } finally { transition.current = false; }
  };
  const adopt = async (current: number) => {
    const value = await auth.session();
    if (current !== generation.current) throw new Error("Session changed. Please try again.");
    apply(value); channel.current?.postMessage("refresh");
  };
  const logout = async () => {
    if (transition.current) throw new Error("Session update in progress.");
    transition.current = true;
    generation.current++; controller.current?.abort();
    try {
    try { await auth.logout(); }
    catch (cause) { if (!(cause instanceof ApiError && cause.status === 401)) throw cause; }
    clear(); channel.current?.postMessage("refresh");
    } finally { transition.current = false; }
  };
  const switchTenant = async (tenantId: string) => {
    if (transition.current) throw new Error("Session update in progress.");
    transition.current = true;
    const current = ++generation.current; controller.current?.abort(); setStatus("loading");
    try {
      const value = await auth.switchTenant(tenantId);
      if (current !== generation.current) return;
      apply({ ...value, status: "authenticated" }); channel.current?.postMessage("refresh");
    } catch (cause) {
      if (current === generation.current) { setStatus("error"); setError(cause instanceof Error ? cause.message : "Session unavailable"); }
      throw cause;
    } finally { transition.current = false; }
  };
  const can = useCallback((permission: string) => session?.permissions.includes(permission) ?? false, [session]);
  const switchFiscalEnvironment = useCallback((env: "test" | "live") => {
    setFiscalEnv(env);
    setFiscalEnvironment(env);
  }, []);
  return <AuthContext.Provider value={{ session, status, error, tenantId: session?.activeTenantId ?? null, permissions: session?.permissions ?? [], features: { nfeProduction: session?.features?.nfeProduction === true }, isPlatformAdmin: session?.isPlatformAdmin === true, profile: session?.profile ?? null, isLoading: status === "loading", isAuthenticated: status === "authenticated", fiscalEnvironment, switchFiscalEnvironment, refreshSession, verifyCode, signInWithPasskey, verifyTwoFactor, logout, switchTenant, can }}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
