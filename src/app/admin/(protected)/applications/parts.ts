import type { JoinStatus } from "@/modules/registry/join-rules";

/** The step's colour in lists and on the application's page. */
export const STEP_TONE: Record<JoinStatus, "amber" | "purple" | "green" | "gray"> = {
  NEW: "amber",
  IN_PROGRESS: "purple",
  WAITING: "purple",
  ACCEPTED: "green",
  DECLINED: "gray",
  WITHDRAWN: "gray",
  DISCARDED: "gray",
};

/** A phone kept in E.164 (+961…), as links: a call and a WhatsApp chat. */
export const telHref = (e164: string) => `tel:${e164}`;
export const whatsappHref = (e164: string) => `https://wa.me/${e164.replace(/\D/g, "")}`;
