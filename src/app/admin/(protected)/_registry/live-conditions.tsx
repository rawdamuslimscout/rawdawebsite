"use client";

import { useEffect, useRef } from "react";
import { liveShown, type LiveRules } from "@/modules/registry/conditions";

/**
 * Shows and hides a form's custom fields while it is filled (13b), with the
 * published conditions: each field sits in a `fieldset[data-cf]`, hidden and
 * disabled while its conditions don't hold, so its input is not sent. The
 * browser only follows the rule: the server applies it again when saving.
 */
export function LiveConditions({ rules }: { rules: LiveRules }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const answerOf = (key: string) => {
      const out: string[] = [];
      form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="cf:${CSS.escape(key)}"]`).forEach((el) => {
        if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
          if (el.checked && el.value) out.push(el.value);
        } else if (el.value.trim()) {
          out.push(el.value.trim());
        }
      });
      return out;
    };
    const apply = () => {
      const shown = liveShown(rules, answerOf);
      form.querySelectorAll<HTMLFieldSetElement>("fieldset[data-cf]").forEach((set) => {
        const on = shown.has(set.dataset.cf ?? "");
        set.hidden = !on;
        set.disabled = !on;
      });
    };
    apply();
    form.addEventListener("input", apply);
    form.addEventListener("change", apply);
    return () => {
      form.removeEventListener("input", apply);
      form.removeEventListener("change", apply);
    };
  }, [rules]);
  return <span ref={ref} hidden />;
}
