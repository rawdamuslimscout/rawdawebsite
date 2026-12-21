"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Fired by code that moves to another page without a link (the page search). */
export const NAV_START_EVENT = "rf-nav-start";

type Phase = "idle" | "start" | "loading" | "done";

/**
 * A thin bar at the top of the screen from the moment a link inside the
 * portal is followed (or a filter form is sent) until the new page arrives,
 * so a click never looks ignored. Server-action forms keep their own spinner.
 */
export default function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams()?.toString();
  const [phase, setPhase] = useState<Phase>("idle");
  const where = useRef(`${pathname}?${search}`);

  useEffect(() => {
    const start = () => setPhase("start");
    // Next's links cancel the browser's own navigation to do theirs: a cancelled click still counts.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a") : null;
      if (!a || !a.href || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      start();
    };
    // Only a form that goes to an address (a filter); a form that saves keeps its own spinner.
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target instanceof HTMLFormElement ? e.target : null;
      const action = form?.getAttribute("action");
      if (!form || action === null || action === undefined || action.startsWith("javascript:")) return;
      if ((form.getAttribute("method") ?? "get").toLowerCase() === "get") start();
    };
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    window.addEventListener(NAV_START_EVENT, start);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
      window.removeEventListener(NAV_START_EVENT, start);
    };
  }, []);

  // Start at nothing, then grow slowly towards the end on the next frame.
  useEffect(() => {
    if (phase !== "start") return;
    const id = requestAnimationFrame(() => setPhase("loading"));
    return () => cancelAnimationFrame(id);
  }, [phase]);

  // The new page is here: fill the bar, then let it fade.
  useEffect(() => {
    const now = `${pathname}?${search}`;
    if (now === where.current) return;
    where.current = now;
    setPhase((p) => (p === "idle" ? p : "done"));
  }, [pathname, search]);
  useEffect(() => {
    if (phase !== "done") return;
    const id = setTimeout(() => setPhase("idle"), 450);
    return () => clearTimeout(id);
  }, [phase]);
  // Never stuck: a navigation that went nowhere (an error, the same page) ends after a while.
  useEffect(() => {
    if (phase !== "loading") return;
    const id = setTimeout(() => setPhase("done"), 15000);
    return () => clearTimeout(id);
  }, [phase]);

  const width = phase === "start" || phase === "idle" ? "0%" : phase === "loading" ? "85%" : "100%";
  const transition =
    phase === "loading" ? "width 8s cubic-bezier(0.1, 0.7, 0.2, 1)" : phase === "done" ? "width 200ms ease-out, opacity 250ms ease 200ms" : "none";
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] print:hidden">
      <div
        className="absolute right-0 top-0 h-full rounded-l-full bg-gradient-to-l from-brand-purple via-brand-purple-light to-brand-turquoise shadow-[0_0_8px_rgba(75,42,130,0.45)]"
        style={{ width, transition, opacity: phase === "start" || phase === "loading" ? 1 : 0 }}
      />
    </div>
  );
}
