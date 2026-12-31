import { IBM_Plex_Sans_Arabic } from "next/font/google";

/**
 * The system's reading face: drawn for interfaces, clear at small sizes, with
 * figures that line up in columns. Loaded only by the admin and sign-in layouts.
 */
export const misFont = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mis",
  display: "swap",
});
