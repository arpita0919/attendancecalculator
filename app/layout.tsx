import type { Metadata, Viewport } from "next";
import { Open_Sans, VT323 } from "next/font/google";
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

export const viewport: Viewport = {
  themeColor: "#3c9cf0",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${aero.variable} ${lcd.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
