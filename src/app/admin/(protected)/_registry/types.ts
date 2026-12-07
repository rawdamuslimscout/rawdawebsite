/** What every registry server action returns to the browser. */
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };
