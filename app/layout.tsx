import type { Metadata, Viewport } from "next";
import { Open_Sans, VT323 } from "next/font/google";
import { THEME_COLORS, THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const aero = Open_Sans({
  variable: "--font-aero",
  subsets: ["latin"],
});

// Pixel LCD face for the Winamp / Sound Recorder readouts.
const lcd = VT323({
  variable: "--font-lcd",
  weight: "400",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Aero Attendance",
  description: "Frutiger Aero attendance calculator: recovery plans, safe skips and what-if simulations from your timetable and ERP screenshots.",
};

// OS-based defaults for the first parse; the head script and the toggle then repaint them to the chosen skin.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${aero.variable} ${lcd.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Picks day or night before first paint, so the page never flashes the wrong sky. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
