import * as React from "react";

/**
 * Reads remembered for the length of one server render (React's `cache`): a
 * page whose layout, header and services each check the same permissions
 * reads them from the database once. Outside a render (server actions, tests,
 * scripts) React's `cache` calls straight through, and so does this where the
 * React in use has none.
 *
 * Only for the shared client. A transaction's client is new for each
 * transaction and every read inside it goes to the database, so a change it
 * makes is seen at once: `perRender` callers pass transactions through
 * uncached (`isTransactionClient`).
 */
type Fn<A extends unknown[], R> = (...args: A) => R;
type CacheFn = <A extends unknown[], R>(fn: Fn<A, R>) => Fn<A, R>;

const reactCache: CacheFn | undefined = (React as unknown as { cache?: CacheFn }).cache;

export function perRender<A extends unknown[], R>(fn: Fn<A, R>): Fn<A, R> {
  return reactCache ? reactCache(fn) : fn;
}

/** Prisma's interactive transaction client has no `$transaction` of its own. */
export function isTransactionClient(db: object): boolean {
  return !("$transaction" in db);
}
