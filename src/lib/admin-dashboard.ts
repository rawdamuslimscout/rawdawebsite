import { getSiteEditorId } from "@/lib/session";
import { getDelegate, resourceRegistry } from "@/lib/admin-resources";

/**
 * How many items each website-content section holds, for the admin home page.
 * Null when the signed-in user may not edit the website (site.content): the
 * check is made here, not left to the page.
 */
export async function getContentCounts(): Promise<Map<string, number | null> | null> {
  if (!(await getSiteEditorId())) return null;
  const entries = Object.values(resourceRegistry).filter((r) => !r.navHidden);
  const counts = await Promise.all(
    entries.map(async (r): Promise<[string, number | null]> => {
      try {
        const delegate = getDelegate(r.key);
        return [r.key, (await delegate?.count?.({ where: r.scope })) ?? 0];
      } catch (err) {
        console.error(`[admin] counting ${r.key} failed`, err);
        return [r.key, null];
      }
    }),
  );
  return new Map(counts);
}
