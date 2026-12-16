import type { Metadata, Viewport } from "next";
import { Source_Sans_3 } from "next/font/google";
import "./globals.css";
import { DataProvider } from "@/components/DataProvider";
import { Sidebar } from "@/components/Sidebar";

const sans = Source_Sans_3({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: { default: "FilingLens · NSE announcement timing & price reaction", template: "%s · FilingLens" },
  description: "Does announcement timing affect price reaction? Pre-market vs post-market NSE filings: live event-study dashboard (PGDM capstone, Sudhanshu Kumar).",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#e11d48" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={sans.variable}>
      <body>
        <DataProvider>
          <div className="shell">
            <Sidebar />
            <div className="content">
              {children}
              <footer className="foot muted small">
                FilingLens · TimingEffect: PGDM capstone project by Sudhanshu Kumar (PGDM/25/158), Imperial School of Banking and Management Studies, Pune.
                Guide: Mr. Tejas Jadhav. Filings © NSE; prices via Yahoo Finance. A research tool, not investment advice.
              </footer>
            </div>
          </div>
        </DataProvider>
      </body>
    </html>
  );
}
