import { IMPACT_RULE } from "@/lib/eventStudy";
import { NSE_HOLIDAYS } from "@/lib/calendar";

export const metadata = { title: "Methodology · FilingLens" };

export default function Methodology() {
  return (
    <main className="main prose">
      <section className="hero card">
        <div className="eyebrow">Project report companion</div>
        <h1>Methodology &amp; data governance</h1>
        <p className="lead">How FilingLens / TimingEffect turns an NSE disclosure into a reproducible price-reaction observation. Every dashboard number links back to these definitions.</p>
      </section>

      <section className="card">
        <h3>1. Timing buckets (clock rule)</h3>
        <table className="data"><thead><tr><th>Bucket</th><th>Rule</th></tr></thead><tbody>
          <tr><td>Pre-market</td><td>Before 09:15:00 IST</td></tr>
          <tr><td>During-market</td><td>09:15:00 – 15:30:00 IST inclusive</td></tr>
          <tr><td>Post-market</td><td>After 15:30:00 IST</td></tr>
          <tr><td>Unknown</td><td>Timestamp missing or unparseable — excluded</td></tr>
        </tbody></table>
        <p>These are research buckets, not official NSE categories. Timezone-aware timestamps are converted to Asia/Kolkata; naive timestamps are read as IST.</p>
      </section>

      <section className="card">
        <h3>2. Trading-calendar mapping</h3>
        <p>Each filing gets a calendar-aware <strong>session state</strong> and a <strong>reaction session</strong> (the first session whose prices can reflect the news):</p>
        <ul>
          <li>Pre-market or during-market on a trading day → same-day session.</li>
          <li>Post-market → next eligible trading session.</li>
          <li>Weekend / exchange holiday → <em>Non-trading day</em>, mapped to the next eligible session (e.g. Sunday 11:00 is not "During-market").</li>
          <li>Timestamps within 5 minutes of 09:15 or 15:30 are flagged for boundary review.</li>
        </ul>
        <p>Trading days come from the NIFTY 50 price history when loaded (authoritative); otherwise weekdays minus the NSE holiday list ({Object.keys(NSE_HOLIDAYS).length} dates for 2025–2026 — verify against the current NSE circular).</p>
      </section>

      <section className="card">
        <h3>3. Return measures (daily data)</h3>
        <ul>
          <li><strong>Baseline close P₀</strong>: close of the last session before the reaction session. <strong>P₁</strong>: reaction-session close.</li>
          <li><strong>Simple return</strong> = (P₁ / P₀ − 1) × 100. <strong>Opening gap</strong> = (Open_R / P₀ − 1) × 100.</li>
          <li><strong>Market-adjusted AR</strong> = stock return − NIFTY 50 return over the same window.</li>
          <li><strong>Market-model AR</strong> = Rᵢ − (αᵢ + βᵢRₘ), α/β by OLS over 120 sessions ending 10 sessions before the event (≥60 valid observations required).</li>
          <li><strong>CAR[0,+k]</strong> = sum of daily market-adjusted ARs over sessions 0…k.</li>
          <li><strong>Abnormal volume</strong> = reaction-session volume ÷ mean volume of the 20 prior sessions.</li>
          <li>During-market filings use a daily close-to-close proxy, which can include pre-announcement movement.</li>
          <li>Missing inputs stay missing ("Pending" / "Not calculated"); they are never replaced with zero. The current session is ignored until it has closed.</li>
        </ul>
        <h4>Impact label</h4>
        <p>{IMPACT_RULE}</p>
      </section>

      <section className="card">
        <h3>4. Statistical design</h3>
        <p>H₀: no difference in the reaction measure across timing groups. Tests: one-way ANOVA (means, η²), Kruskal–Wallis (distributions, ε²), and pairwise Welch t-tests with Bonferroni correction. Sample filters: eligibility, boundary timestamps, one event per company-session, and confounded same-session filings. The sample-flow counts are shown on the research page.</p>
      </section>

      <section className="card">
        <h3>5. Data sources &amp; governance</h3>
        <ul>
          <li>Announcements: NSE corporate announcements (equities), fetched on request from nseindia.com; or user CSV imports; or a clearly labelled synthetic demo.</li>
          <li>Prices: Yahoo Finance daily chart data (SYMBOL.NS, ^NSEI), split-adjusted.</li>
          <li>Passing validation is structural only — it does not authenticate a filing or prove the public dissemination time.</li>
          <li>Synthetic demo / sample rows must never enter a research sample.</li>
          <li>Review the <a href="https://www.nseindia.com/static/market-data/nse-data-policy" target="_blank" rel="noreferrer">NSE Data Sharing &amp; Usage Policy</a> and <a href="https://www.nseindia.com/static/market-data/corporate-data-subscription" target="_blank" rel="noreferrer">corporate-data subscription</a> terms before use beyond an academic prototype. Official announcements page: <a href="https://www.nseindia.com/static/investor-relations/announcements" target="_blank" rel="noreferrer">nseindia.com</a>.</li>
          <li>Nothing in this application is investment advice.</li>
        </ul>
      </section>
    </main>
  );
}
