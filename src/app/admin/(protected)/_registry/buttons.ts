/**
 * Button styles shared by server pages and client forms. Kept out of
 * forms.tsx ("use client"): a server component cannot call a function
 * exported from a client module.
 */
export type Variant = "primary" | "secondary" | "danger";

const BUTTON: Record<Variant, string> = {
  primary: "bg-brand-purple text-white hover:bg-brand-purple-dark",
  secondary: "border border-brand-purple/20 bg-white text-brand-purple hover:bg-brand-purple-tint",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
};

export const buttonClass = (variant: Variant = "primary") =>
  `inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${BUTTON[variant]}`;
