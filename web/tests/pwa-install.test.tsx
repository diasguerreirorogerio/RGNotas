// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import { InstallAppButton } from "@/components/dashboard/install-app-button";
import { rootMetadata } from "@/lib/root-metadata";
import pt from "@/messages/pt.json";

afterEach(cleanup);

describe("web app manifest", () => {
  const m = manifest();

  it("installs as its own window that opens on the dashboard", () => {
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/app");
    expect(m.id).toBe("/app");
    expect(m.name).toBe("RGNotas");
  });

  it("ships the 192 and 512 icons browsers require to offer the install", () => {
    const sizes = (m.icons ?? []).map((icon) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });

  it("has shortcuts only to dashboard screens", () => {
    for (const shortcut of m.shortcuts ?? []) expect(shortcut.url.startsWith("/app/")).toBe(true);
    expect((m.shortcuts ?? []).map((s) => s.url)).toContain("/app/pos");
  });

  it("tells iPhone and iPad to open it full screen", () => {
    expect(rootMetadata.appleWebApp).toMatchObject({ capable: true, title: "RGNotas" });
  });
});

function renderButton() {
  return render(
    <NextIntlClientProvider locale="pt" messages={pt}>
      <InstallAppButton />
    </NextIntlClientProvider>,
  );
}

function installPrompt(outcome: "accepted" | "dismissed" = "accepted") {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: ReturnType<typeof vi.fn>;
    userChoice: Promise<{ outcome: string }>;
  };
  event.prompt = vi.fn().mockResolvedValue(undefined);
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

describe("install button", () => {
  it("stays hidden until the browser offers the install", () => {
    renderButton();
    expect(screen.queryByRole("button", { name: "Instalar o app" })).toBeNull();
  });

  it("shows once the browser offers it, asks on click, and then hides", async () => {
    renderButton();
    const event = installPrompt();
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    const button = screen.getByRole("button", { name: "Instalar o app" });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Instalar o app" })).toBeNull();
  });

  it("hides when the app gets installed another way", () => {
    renderButton();
    act(() => {
      window.dispatchEvent(installPrompt());
    });
    expect(screen.getByRole("button", { name: "Instalar o app" })).toBeTruthy();
    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    expect(screen.queryByRole("button", { name: "Instalar o app" })).toBeNull();
  });

  it("never shows inside the installed app", () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    try {
      renderButton();
      act(() => {
        window.dispatchEvent(installPrompt());
      });
      expect(screen.queryByRole("button", { name: "Instalar o app" })).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });
});
