import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth-options";

// NextAuth.js endpoints: /api/auth/csrf, /api/auth/callback/credentials,
// /api/auth/session, /api/auth/signout …
const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
