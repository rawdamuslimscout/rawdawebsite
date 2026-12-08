import { notFound, redirect } from "next/navigation";
import { NO_ACCESS_PATH } from "@/lib/session";
import { RegistryError } from "@/modules/registry";

/**
 * Runs a page's read through a registry service: a refusal shows the
 * no-access page, an unknown or malformed id the 404 page. Anything else is
 * a real error (the admin error boundary shows it).
 */
export async function load<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (err instanceof RegistryError) {
      if (err.code === "FORBIDDEN") redirect(NO_ACCESS_PATH);
      // A builder page about a draft that no longer exists (published or discarded meanwhile).
      if (err.code === "NO_DRAFT") redirect("/admin/profile-config");
      if (err.code.endsWith("NOT_FOUND") || err.code === "INVALID_INPUT") notFound();
    }
    throw err;
  }
}
