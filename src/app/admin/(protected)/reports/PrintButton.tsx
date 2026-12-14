"use client";

import { Printer } from "lucide-react";
import { buttonClass } from "../_registry/buttons";

/** Prints the report from the browser (its own print style: no menu, no form, no buttons). */
export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClass("secondary")}>
      <Printer className="h-4 w-4" aria-hidden="true" />
      طباعة
    </button>
  );
}
