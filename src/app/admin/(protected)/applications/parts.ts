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

/** A phone kept in E.164 (+961…), as links: a call and a WhatsApp chat, optionally with a first message to edit. */
export const telHref = (e164: string) => `tel:${e164}`;
export const whatsappHref = (e164: string, text?: string) =>
  `https://wa.me/${e164.replace(/\D/g, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

/** The first message offered to the family: the troop, the child's first name and the reference. */
export const greeting = (firstName: string, reference: string) =>
  `السلام عليكم، معكم أمانة سرّ فوج روضة الفيحاء، بخصوص طلب انتساب ${firstName} (رقم الطلب ${reference}).`;
