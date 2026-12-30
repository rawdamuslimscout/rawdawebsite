/**
 * Button styles shared by server pages and client forms. Kept out of
 * forms.tsx ("use client"): a server component cannot call a function
 * exported from a client module.
 *
 * One primary action per view (filled); everything else is secondary
 * (outlined); what ends or removes something is danger. 44px tall on touch
 * screens, 40px with a pointer.
 */
export type Variant = "primary" | "secondary" | "danger";

const BUTTON: Record<Variant, string> = {
  primary: "bg-primary text-white shadow-sm hover:bg-primary-strong",
  secondary: "border border-brand-purple/25 bg-surface text-brand-purple hover:border-brand-purple/40 hover:bg-brand-purple-tint",
  danger: "border border-danger-line bg-surface text-danger hover:bg-danger-soft",
};

export const buttonClass = (variant: Variant = "primary") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-10 ${BUTTON[variant]}`;
