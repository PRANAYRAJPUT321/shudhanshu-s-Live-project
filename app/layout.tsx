import type { Metadata } from "next";
import "./globals.css";
import { DataProvider } from "@/components/DataProvider";
import { Sidebar } from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "FilingLens · NSE announcement timing & price reaction",
  description: "Does announcement timing affect price reaction? Pre-market vs post-market NSE filings — event-study dashboard (PGDM capstone, Sudhanshu Kumar).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DataProvider>
          <div className="shell">
            <Sidebar />
            <div className="content">
              {children}
              <footer className="foot muted small">
                FilingLens · TimingEffect — PGDM capstone project by Sudhanshu Kumar (PGDM/25/158), Imperial School of Banking and Management Studies, Pune.
                Research tool only; not investment advice.
              </footer>
            </div>
          </div>
        </DataProvider>
      </body>
    </html>
  );
}
