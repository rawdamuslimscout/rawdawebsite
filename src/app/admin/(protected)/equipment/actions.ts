"use server";

import {
  cancelEquipmentItem,
  cancelEquipmentLoan,
  cancelEquipmentMovement,
  createEquipmentItem,
  createEquipmentLoan,
  recordEquipmentMovement,
  recordStocktake,
  returnEquipment,
  updateEquipmentItem,
  updateEquipmentLoan,
} from "@/modules/registry";
import { BORROWER_KINDS, EQUIPMENT_CONDITIONS, EQUIPMENT_SOURCES, LEAVE_REASONS, parseQuantity } from "@/modules/registry/equipment-rules";
import { FUND_CURRENCIES } from "@/modules/registry/fund-rules";
import { nullableText, optionalNumber, optionalText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * The stores' actions (increment 12d). The bound place and ids only name what
 * the page shows; the services look them up and check that the reader keeps
 * that store. What a line holds, the serials and the stocktake's day come
 * from the database.
 */

const changed = (place: string, ...pages: string[]) => ({
  revalidate: [...pages.map((p) => `/admin/equipment/${place}/${p}`), `/admin/equipment/${place}`, "/admin/equipment", "/admin"],
});

/** One of the listed values, or a value the service refuses. */
const oneOf = <T extends string>(values: readonly T[], value: string): T => values.find((v) => v === value) ?? (value as T);
const nullableOneOf = <T extends string>(values: readonly T[], value: string | null): T | null => (value ? oneOf(values, value) : null);
/** A count as typed; what is not one is refused by the service. */
const count = (form: FormData, name: string, min = 1) => parseQuantity(text(form, name), min) ?? Number.NaN;

type Saved = { id: string; serial: number };

export async function createEquipmentItemAction(place: string, form: FormData): Promise<ActionResult<Saved>> {
  return registryAction(
    async (actor) =>
      createEquipmentItem(actor, {
        place,
        date: text(form, "date"),
        name: text(form, "name"),
        kind: text(form, "kind"),
        quantity: count(form, "quantity"),
        condition: oneOf(EQUIPMENT_CONDITIONS, text(form, "condition")),
        unitValue: text(form, "unitValue"),
        currency: nullableOneOf(FUND_CURRENCIES, nullableText(form, "currency")),
        source: oneOf(EQUIPMENT_SOURCES, text(form, "source")),
        sourceNote: text(form, "sourceNote"),
        notes: text(form, "notes"),
        serial: optionalNumber(form, "serial"),
      }),
    changed(place),
  );
}

export async function updateEquipmentItemAction(place: string, itemId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const source = optionalText(form, "source");
    await updateEquipmentItem(actor, {
      itemId,
      name: optionalText(form, "name"),
      kind: optionalText(form, "kind"),
      unitValue: optionalText(form, "unitValue"),
      currency: form.has("currency") ? nullableOneOf(FUND_CURRENCIES, nullableText(form, "currency")) : undefined,
      source: source === undefined ? undefined : oneOf(EQUIPMENT_SOURCES, source),
      sourceNote: optionalText(form, "sourceNote"),
      notes: optionalText(form, "notes"),
      serial: optionalNumber(form, "serial"),
    });
    return undefined;
  }, changed(place, itemId));
}

export async function cancelEquipmentItemAction(place: string, itemId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelEquipmentItem(actor, { id: itemId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, itemId));
}

/** What leaves a line: out, to another store, or into a line of another condition. */
export async function recordMovementAction(place: string, itemId: string, form: FormData): Promise<ActionResult<{ made: { id: string; serial: number; place: string } | null }>> {
  return registryAction(async (actor) => {
    const base = { itemId, quantity: count(form, "quantity"), date: text(form, "date"), note: text(form, "note") };
    const kind = text(form, "kind");
    const result =
      kind === "MOVED"
        ? await recordEquipmentMovement(actor, { ...base, kind, to: text(form, "to") })
        : kind === "CONDITION"
          ? await recordEquipmentMovement(actor, { ...base, kind, condition: oneOf(EQUIPMENT_CONDITIONS, text(form, "condition")) })
          : await recordEquipmentMovement(actor, { ...base, kind: "LEFT", reason: oneOf(LEAVE_REASONS, text(form, "reason")) });
    return { made: result.made };
  }, changed(place, itemId));
}

export async function cancelMovementAction(place: string, itemId: string, movementId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelEquipmentMovement(actor, { id: movementId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, itemId));
}

/** A new loan: the lines lent are the form's «qty-<line>» fields with a count. */
export async function createLoanAction(place: string, form: FormData): Promise<ActionResult<Saved>> {
  return registryAction(async (actor) => {
    const lines = [...form.keys()]
      .filter((k) => k.startsWith("qty-") && text(form, k).trim() !== "" && text(form, k).trim() !== "0")
      .map((k) => ({ itemId: k.slice(4), quantity: count(form, k) }));
    return createEquipmentLoan(actor, {
      place,
      borrowerKind: oneOf(BORROWER_KINDS, text(form, "borrowerKind")),
      memberId: nullableText(form, "memberId"),
      borrowerPlace: nullableText(form, "borrowerPlace"),
      borrowerName: text(form, "borrowerName"),
      lentOn: text(form, "lentOn"),
      dueOn: text(form, "dueOn"),
      notes: text(form, "notes"),
      lines,
    });
  }, changed(place, "loans"));
}

export async function updateLoanAction(place: string, loanId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateEquipmentLoan(actor, { loanId, dueOn: optionalText(form, "dueOn"), notes: optionalText(form, "notes") });
    return undefined;
  }, changed(place, "loans", `loans/${loanId}`));
}

export async function cancelLoanAction(place: string, loanId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelEquipmentLoan(actor, { id: loanId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, "loans", `loans/${loanId}`));
}

/** A return: the lines ticked («back-<line>»), each with how many came back and in what condition. */
export async function returnLoanAction(place: string, loanId: string, form: FormData): Promise<ActionResult<{ lost: number; conditions: number }>> {
  return registryAction(async (actor) => {
    const lines = form
      .getAll("back")
      .map(String)
      .map((id) => {
        const returnedQuantity = count(form, `count-${id}`, 0);
        return {
          loanItemId: id,
          returnedQuantity,
          returnCondition: returnedQuantity > 0 ? nullableOneOf(EQUIPMENT_CONDITIONS, nullableText(form, `condition-${id}`)) : null,
          note: text(form, `note-${id}`),
        };
      });
    const result = await returnEquipment(actor, { loanId, returnedOn: text(form, "returnedOn"), lines });
    return { lost: result.lost, conditions: result.conditions };
  }, changed(place, "loans", `loans/${loanId}`));
}

/** The stocktake: every line listed («line»), with what the page showed and what was found. */
export async function recordStocktakeAction(place: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => {
    const lines = form
      .getAll("line")
      .map(String)
      .map((id) => ({
        itemId: id,
        expected: count(form, `expected-${id}`, 0),
        onLoan: count(form, `onLoan-${id}`, 0),
        condition: oneOf(EQUIPMENT_CONDITIONS, text(form, `condition-${id}`)),
        counted: count(form, `counted-${id}`, 0),
        conditionFound: oneOf(EQUIPMENT_CONDITIONS, text(form, `found-${id}`) || text(form, `condition-${id}`)),
        note: text(form, `note-${id}`),
      }));
    return recordStocktake(actor, { place, note: text(form, "note"), lines });
  }, changed(place, "stocktakes"));
}
