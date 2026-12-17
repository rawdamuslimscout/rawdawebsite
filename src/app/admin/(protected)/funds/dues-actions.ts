"use server";

import {
  addDuesRate,
  cancelDuesExemption,
  cancelDuesPayment,
  cancelFundTransfer,
  collectDues,
  createDuesExemption,
  createDuesPlan,
  receiveFundTransfer,
  removeDuesRate,
  sendFundTransfer,
  updateDuesExemption,
  updateDuesPlan,
} from "@/modules/registry";
import { DUES_COLLECTORS, DUES_FREQUENCIES } from "@/modules/registry/dues-rules";
import { FUND_CURRENCIES } from "@/modules/registry/fund-rules";
import { nullableText, optionalNumber, optionalText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * The dues' and the handovers' actions (increment 12c2). The bound place and
 * ids only name what the page shows; the services look them up and check
 * that the reader keeps that fund. The amounts owed come from the plan and
 * the exemptions, never from the form.
 */

const changed = (place: string, planId?: string) => ({
  revalidate: [...(planId ? [`/admin/funds/${place}/dues/${planId}`] : []), `/admin/funds/${place}/dues`, `/admin/funds/${place}`, "/admin/funds", "/admin"],
});

/** One of the listed values, or a value the service refuses. */
const oneOf = <T extends string>(values: readonly T[], value: string): T => values.find((v) => v === value) ?? (value as T);

/** A month («2026-09») is its first day; a day stays as it is. */
const monthOrDay = (value: string) => (/^\d{4}-\d{2}$/.test(value.trim()) ? `${value.trim()}-01` : value.trim());
const optionalMonthOrDay = (form: FormData, name: string) => {
  const v = optionalText(form, name);
  return v === undefined ? undefined : v.trim() ? monthOrDay(v) : null;
};

/** «100» for a whole exemption, else the share typed. */
const percentOf = (form: FormData) => (text(form, "whole") === "1" ? 100 : Number(text(form, "percent").trim() || Number.NaN));

const rateFields = (form: FormData) => ({
  start: monthOrDay(text(form, "start")),
  frequency: oneOf(DUES_FREQUENCIES, text(form, "frequency")),
  amount: text(form, "amount"),
  currency: oneOf(FUND_CURRENCIES, text(form, "currency")),
  siblingAmount: text(form, "siblingAmount"),
  councilAmount: text(form, "councilAmount"),
  councilSiblingAmount: text(form, "councilSiblingAmount"),
  siblingsFreeFrom: optionalNumber(form, "siblingsFreeFrom"),
  councilSiblingsFreeFrom: optionalNumber(form, "councilSiblingsFreeFrom"),
});

export async function createDuesPlanAction(place: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(
    async (actor) =>
      createDuesPlan(actor, {
        place,
        name: text(form, "name"),
        collector: oneOf(DUES_COLLECTORS, text(form, "collector") || "FUND"),
        notes: text(form, "notes"),
        places: form.getAll("places").filter((v): v is string => typeof v === "string"),
        ...rateFields(form),
      }),
    changed(place),
  );
}

export async function updateDuesPlanAction(place: string, planId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const collector = optionalText(form, "collector");
    await updateDuesPlan(actor, {
      planId,
      name: optionalText(form, "name"),
      notes: optionalText(form, "notes"),
      collector: collector === undefined ? undefined : oneOf(DUES_COLLECTORS, collector),
      // The list of places is sent whole, or not at all.
      places: form.has("placesShown") ? form.getAll("places").filter((v): v is string => typeof v === "string") : undefined,
    });
    return undefined;
  }, changed(place, planId));
}

export async function stopDuesPlanAction(place: string, planId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateDuesPlan(actor, { planId, endDate: nullableText(form, "endDate") ? monthOrDay(text(form, "endDate")) : null });
    return undefined;
  }, changed(place, planId));
}

export async function addDuesRateAction(place: string, planId: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => addDuesRate(actor, { planId, ...rateFields(form) }), changed(place, planId));
}

export async function removeDuesRateAction(place: string, planId: string, rateId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeDuesRate(actor, { rateId });
    return undefined;
  }, changed(place, planId));
}

export async function collectDuesAction(place: string, planId: string, form: FormData): Promise<ActionResult<{ count: number }>> {
  return registryAction(async (actor) => {
    const items = form
      .getAll("pay")
      .filter((v): v is string => typeof v === "string")
      .map((v) => {
        const [memberId, period] = v.split("|");
        return { memberId: memberId ?? "", period: period ?? "" };
      });
    const result = await collectDues(actor, { planId, place, date: text(form, "date"), items });
    return { count: result.count };
  }, changed(place, planId));
}

export async function cancelDuesPaymentAction(place: string, planId: string, paymentId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelDuesPayment(actor, { paymentId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, planId));
}

export async function createDuesExemptionAction(place: string, planId: string, memberId: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(
    async (actor) =>
      createDuesExemption(actor, {
        planId,
        memberId,
        fromDate: monthOrDay(text(form, "fromDate")),
        untilDate: nullableText(form, "untilDate") ? monthOrDay(text(form, "untilDate")) : null,
        percent: percentOf(form),
        note: text(form, "note"),
      }),
    changed(place, planId),
  );
}

export async function updateDuesExemptionAction(place: string, planId: string, exemptionId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateDuesExemption(actor, {
      exemptionId,
      fromDate: optionalMonthOrDay(form, "fromDate") ?? undefined,
      untilDate: optionalMonthOrDay(form, "untilDate"),
      percent: form.has("whole") || form.has("percent") ? percentOf(form) : undefined,
      note: optionalText(form, "note"),
    });
    return undefined;
  }, changed(place, planId));
}

export async function cancelDuesExemptionAction(place: string, planId: string, exemptionId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelDuesExemption(actor, { id: exemptionId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, planId));
}

export async function sendTransferAction(place: string, form: FormData): Promise<ActionResult<{ id: string; transferId: string; serial: number }>> {
  return registryAction(
    async (actor) =>
      sendFundTransfer(actor, {
        from: place,
        to: text(form, "to"),
        date: text(form, "date"),
        amount: text(form, "amount"),
        currency: oneOf(FUND_CURRENCIES, text(form, "currency")),
        planId: nullableText(form, "planId"),
        note: text(form, "note"),
      }),
    changed(place),
  );
}

export async function receiveTransferAction(place: string, transferId: string, form: FormData): Promise<ActionResult<{ serial: number }>> {
  return registryAction(async (actor) => receiveFundTransfer(actor, { transferId, date: text(form, "date") }), changed(place));
}

export async function cancelTransferAction(place: string, transferId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelFundTransfer(actor, { transferId, reason: text(form, "reason") });
    return undefined;
  }, changed(place));
}
