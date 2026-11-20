import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "ECDIS.AI — Intelligent Maritime Navigation & AI Decision Support Platform",
  description:
    "Owner-controlled maritime navigation, IHO S-52 hydrographic chart visualization, GPS positioning, route planning, CPA/TCPA AIS radar, maritime weather, and bilingual AI decision support.",
  manifest: "/manifest.json",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#060D1A] text-slate-100 antialiased selection:bg-cyan-500/30 selection:text-cyan-200 overflow-x-hidden">
        {children}
      </body>
    </html>
  );
}
