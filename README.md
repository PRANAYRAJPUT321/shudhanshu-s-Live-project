# FilingLens · TimingEffect

**Does announcement timing affect price reaction? Pre-market versus post-market NSE filings**

PGDM capstone project — Sudhanshu Kumar (PGDM/25/158), Imperial School of Banking and Management Studies, Pune. Project guide: Mr. Tejas Jadhav.

A web application that collects NSE corporate announcements, classifies when each one was published (pre-market, during-market, post-market or non-trading day), maps it to the first trading session that could react, and measures the stock-price reaction with an event study. A research page then tests whether the reaction differs by timing group.

This is the working build of the system described in the project report. The original Streamlit prototype was rewritten in Next.js so that it can be hosted on Vercel.

## Features

| Area | What it does | Report section |
|---|---|---|
| **Dashboard** (`/`) | NSE announcement monitor: filing timeline, KPIs, searchable table of announcements and market reaction, event-study panel with a price chart against NIFTY 50, CSV export | §4, §19 |
| **Data sources** | Live NSE + Yahoo Finance · your imported CSV filings · a labelled synthetic demo | §5 |
| **Filing ingestion** (`/ingest`) | CSV upload, required-column check, symbol and IST timestamp normalisation, timing buckets, SHA-256 fallback IDs, duplicate-ID flags, save only valid rows, upsert by ID, filter, export, import-batch history, Verified/Provisional/Excluded eligibility | §6, §8, §11.3 |
| **Timing and calendar** | 09:15 / 15:30 IST buckets, weekend and NSE-holiday detection, next-eligible-session mapping, ±5-minute boundary review flag | §7 |
| **Event study** | Pre-filing and post-filing close, move, simple return, opening gap, NIFTY-adjusted abnormal return (AR), market-model AR (OLS α/β), CAR[0,+1] and CAR[0,+5], abnormal volume, documented impact rule. Missing data stays "Pending" and is never set to zero. | §9, App. B |
| **Timing research** (`/research`) | Sample-flow filters (eligibility, boundary, de-duplication, confounding), descriptive statistics with 95% confidence intervals, ANOVA, Kruskal-Wallis, Welch t-tests with Bonferroni correction, strip chart | §10 |
| **Methodology** (`/methodology`) | Definitions behind every number on the dashboard | §9–11 |

## Run locally

Requires Node.js 20 or later.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests for the report's §11.2 test cases
npm run build && npm start
```

## Deploy on Vercel

Import this GitHub repository in Vercel. It is detected as Next.js and needs no environment variables or settings. The API routes `/api/nse` and `/api/prices` run as serverless functions.

## Architecture

```
app/
  page.tsx              dashboard + event-study panel
  ingest/page.tsx       CSV ingestion & validation workflow
  research/page.tsx     timing-group statistics
  methodology/page.tsx  definitions
  api/nse/route.ts      live NSE corporate announcements (server-side, cookie warm-up)
  api/prices/route.ts   Yahoo Finance daily OHLCV for SYMBOL.NS and ^NSEI
lib/
  calendar.ts     timestamp parsing, timing buckets, NSE trading calendar, session mapping
  ingestion.ts    schema check, normalisation, validation, IDs, upsert, CSV export
  eventStudy.ts   returns, abnormal returns, market model, CAR, volume, impact rule
  stats.ts        descriptive stats, ANOVA, Kruskal-Wallis, Welch t, OLS
  demo.ts         synthetic demo dataset (fictional companies)
  store.ts        browser persistence (replaces the local SQLite file)
components/       sidebar, data provider, price chart, status bar
tests/            node:test unit tests
public/sample_filings.csv   CSV template with synthetic rows (includes deliberate errors)
```

## Data notes and limitations

- **NSE**: announcements come from the public JSON endpoint behind the NSE announcements page. NSE uses bot protection and sometimes blocks cloud IP addresses. When that happens the app shows an error. You can retry, use CSV import, or switch to the demo. Read the [NSE Data Sharing & Usage Policy](https://www.nseindia.com/static/market-data/nse-data-policy) before using the data beyond an academic prototype.
- **Prices**: Yahoo Finance daily bars, adjusted for splits. The current session is ignored until it closes. During-market filings use daily close-to-close returns, which only approximate the reaction.
- **Storage**: Vercel has no persistent disk, so imported filings are saved in the browser's localStorage. Use Export CSV to keep a copy.
- **Validation is structural only.** It does not confirm that a filing is genuine or prove when it was first made public.
- **Demo and sample rows are synthetic.** Never include them in a research sample.
- This is a research tool and not investment advice.
