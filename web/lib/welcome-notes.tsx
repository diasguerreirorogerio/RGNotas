"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/** Notes a new account gets once at sign-up (Admin → Cobrança); 0 = none. */
const WelcomeNotesContext = createContext<number | null>(null);

export function WelcomeNotesProvider({ notes, children }: { notes: number; children: ReactNode }) {
  return <WelcomeNotesContext.Provider value={notes}>{children}</WelcomeNotesContext.Provider>;
}

/** The number from the provider; without one, asks the API once (0 until it answers or on error). */
export function useWelcomeNotes(): number {
  const provided = useContext(WelcomeNotesContext);
  const [fetched, setFetched] = useState(0);
  useEffect(() => {
    if (provided !== null) return;
    let alive = true;
    fetch("/api/proxy/v1/signup-offer", { headers: { accept: "application/json" } })
      .then((response) => (response.ok ? (response.json() as Promise<{ welcome_free_notes?: unknown }>) : null))
      .then((body) => {
        const notes = body?.welcome_free_notes;
        if (alive && typeof notes === "number" && Number.isInteger(notes) && notes >= 0) setFetched(notes);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [provided]);
  return provided ?? fetched;
}
