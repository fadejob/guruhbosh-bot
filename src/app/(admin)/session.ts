import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sessionOk } from "@/modules/admin/auth";

export const COOKIE = "gb_panel";
export const NOTE = "gb_note";
export const signedIn = async () => sessionOk((await cookies()).get(COOKIE)?.value, process.env.ADMIN_PASSWORD);

/** First line of every page and action below the sign-in. */
export async function requireAdmin() {
  if (!(await signedIn())) redirect("/");
}
