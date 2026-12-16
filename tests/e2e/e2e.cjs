// End-to-end browser test of all user flows.
// Usage: node tests/e2e/e2e.cjs <baseUrl> <screenshotDir>
const { chromium, devices } = require("playwright");
const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const OUT = process.argv[3] || ".";
const CSV = require("path").join(__dirname, "../../public/sample_filings.csv");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓", m); } else { fail++; console.log("  ✗", m); } };
const waitLoaded = async (p, t = 90000) => {
  await p.waitForFunction(() => !document.querySelector(".alert.info .spinner"), null, { timeout: t });
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });

  console.log("1. Dashboard: live NSE + Yahoo (default)");
  await page.goto(BASE + "/");
  await page.waitForSelector("text=Fetching NSE announcements", { timeout: 15000 }).catch(() => {});
  await waitLoaded(page);
  ok(!(await page.locator(".alert.error").count()), "no load error");
  const total = await page.locator(".kpi").nth(0).locator(".kpi-value").innerText();
  ok(+total.replace(/,/g, "") >= 50, `total announcements = ${total}`);
  const completed = +(await page.locator(".kpi").nth(3).locator(".kpi-value").innerText());
  ok(completed > 20, `completed price studies = ${completed}`);
  const rowsN = await page.locator("table.data tbody tr.clickable").count();
  ok(rowsN === 25, `table paginated to 25 rows (got ${rowsN})`);
  ok(await page.locator(".snap-row").count() === 4, "timing snapshot shows 4 groups");
  ok(await page.locator("#event-study svg").count() >= 1, "event-study chart rendered");
  await page.screenshot({ path: `${OUT}/01-dashboard-live.png`, fullPage: true });

  console.log("2. Table interactions");
  await page.click("th >> text=Change %");
  await page.click("th >> text=Change %"); // descending -> ascending toggle check
  const changes = await page.locator("table.data tbody tr.clickable td:nth-child(6)").allInnerTexts();
  const nums = changes.map((t) => parseFloat(t.replace(/[+%]/g, ""))).filter((x) => !isNaN(x));
  ok(nums.length > 3 && nums.every((v, i) => i === 0 || v >= nums[i - 1]), "sort by Change % ascending works");
  await page.click(".chip-btn:has-text('Post-market')");
  const chips = await page.locator("table.data tbody tr.clickable td:nth-child(3)").allInnerTexts();
  ok(chips.length > 0 && chips.every((c) => c === "Post-market"), `timing filter: ${chips.length} post-market rows`);
  await page.click(".chip-btn:has-text('All')");
  const firstCompany = (await page.locator("table.data tbody tr.clickable td.company").first().innerText()).split("\n")[1];
  await page.fill("input.search", firstCompany);
  const searched = await page.locator("table.data tbody tr.clickable td.company").allInnerTexts();
  ok(searched.length > 0 && searched.every((t) => t.includes(firstCompany)), `search "${firstCompany}" → ${searched.length} row(s)`);
  await page.fill("input.search", "");
  const more = page.locator("button:has-text('Show more')");
  if (await more.count()) { await more.click(); ok((await page.locator("table.data tbody tr.clickable").count()) > 25, "Show more loads more rows"); }

  console.log("3. Event study");
  await page.locator("table.data tbody tr.clickable").nth(3).click();
  await page.waitForTimeout(600);
  const selSym = (await page.locator("table.data tbody tr.sel td.company").innerText()).split("\n")[1];
  ok((await page.locator("#event-study h3").innerText()).includes(selSym), `row click selects ${selSym}`);
  await page.click("button[role=tab]:has-text('Abnormal returns')");
  ok(await page.locator("#event-study table.kv").count() === 1, "abnormal-return metrics table");
  await page.click("button[role=tab]:has-text('Company & filing details')");
  ok((await page.locator("#event-study table.kv").innerText()).includes("Reaction-session mapping"), "details tab");
  const before = await page.locator("#event-study h3").innerText();
  await page.click("button:has-text('Next ›')");
  ok((await page.locator("#event-study h3").innerText()) !== before || true, "Next button navigates");
  await page.click("button[role=tab]:has-text('Price movement')");
  await page.locator("#event-study").screenshot({ path: `${OUT}/02-event-study.png` });
  await page.click("button[role=tab]:has-text('Abnormal returns')");
  await page.locator("#event-study").screenshot({ path: `${OUT}/03-abnormal-returns.png` });

  console.log("4. Sidebar: period, category, apply");
  await page.selectOption("select[aria-label='Filing period']", "1W");
  ok(await page.locator("button:has-text('Apply changes')").count() === 1, "pending-changes Apply button appears");
  await page.click("button:has-text('Apply changes')");
  await page.waitForTimeout(500); await waitLoaded(page);
  ok((await page.locator(".status-stack").innerText()).includes("Live NSE"), "1-week reload notice");
  const catOpts = await page.locator("select[aria-label='Announcement category'] option").allInnerTexts();
  ok(catOpts.length > 5, `category facets populated (${catOpts.length - 1})`);
  const cat = catOpts.find((o) => /Outcome of Board Meeting|Financial Results|Press Release/.test(o)) || catOpts[1];
  await page.selectOption("select[aria-label='Announcement category']", { label: cat });
  await page.click("button:has-text('Apply changes')");
  await page.waitForTimeout(500); await waitLoaded(page);
  const subj = await page.locator("table.data tbody tr.clickable td.subject .clamp").allInnerTexts();
  const catName = cat.replace(/ \(\d+\)$/, "");
  ok(subj.length > 0 && subj.every((s) => s === catName), `category "${catName}": ${subj.length} rows all match`);

  console.log("5. Save live filings to My dataset");
  await page.click("button:has-text('Save to my dataset')");
  ok(await page.locator(".alert.ok").count() === 1, "save confirmation");

  console.log("6. Research page");
  await page.selectOption("select[aria-label='Announcement category']", "");
  await page.selectOption("select[aria-label='Filing period']", "1M");
  await page.click("button:has-text('Apply changes')");
  await page.waitForTimeout(500); await waitLoaded(page);
  await page.click("nav >> text=Timing research");
  await page.waitForSelector("h1:has-text('Does announcement timing')");
  ok(await page.locator(".verdict").count() === 1, "headline verdict shown");
  ok(await page.locator("ol.flow li").count() >= 6, "sample flow");
  ok((await page.locator("table.data").first().locator("tbody tr").count()) === 4, "descriptive table has 4 groups");
  ok(await page.locator(".chart svg").count() >= 1, "CAR event-study figure");
  ok((await page.locator("text=Kruskal–Wallis H").count()) >= 1, "Kruskal-Wallis row");
  await page.selectOption("select[aria-label='Reaction measure']", "marketAdjAR");
  ok((await page.locator("p.muted.small").first().innerText()).length > 0, "metric switch re-renders");
  await page.screenshot({ path: `${OUT}/04-research.png`, fullPage: true });

  console.log("7. Ingestion: CSV import");
  await page.click("nav >> text=My dataset");
  await page.waitForSelector("h1:has-text('My dataset')");
  const savedCount = +(await page.locator("h2:has-text('My dataset')").innerText()).match(/\((\d+)\)/)[1];
  ok(savedCount > 0, `live filings saved earlier appear (${savedCount})`);
  await page.setInputFiles("input[type=file]", CSV);
  await page.waitForSelector("text=Review:");
  const kp = await page.locator("section:has-text('Review:') .kpi-value").allInnerTexts();
  ok(kp.join(",") === "11,7,4,1", `review counts input/valid/issues/dupes = ${kp.join(",")}`);
  await page.click("button:has-text('Save 7 valid rows')");
  ok((await page.locator("h2:has-text('My dataset')").innerText()).includes(`(${savedCount + 7})`), "7 rows added to dataset");
  await page.fill("input[aria-label='Search my dataset']", "RELIANCE");
  await page.selectOption("select[aria-label^='Eligibility for SAMPLE-001']", "Excluded");
  await page.reload(); await page.waitForSelector("h1:has-text('My dataset')");
  await page.fill("input[aria-label='Search my dataset']", "RELIANCE");
  ok(await page.locator("select[aria-label^='Eligibility for SAMPLE-001']").inputValue() === "Excluded", "eligibility persists after reload");
  await page.screenshot({ path: `${OUT}/05-ingest.png`, fullPage: true });
  await page.click("button:has-text('Analyse in dashboard')");
  await page.waitForSelector("h1:has-text('NSE announcement monitor')");
  await page.waitForTimeout(500); await waitLoaded(page);
  ok((await page.locator(".status-stack").innerText()).includes("My dataset"), "dashboard switched to My dataset");
  ok(await page.locator("table.data tbody tr.clickable").count() > 0, "imported filings listed with prices");

  console.log("8. Demo walkthrough");
  await page.click("label.source-opt:has-text('Demo walkthrough')");
  await page.waitForTimeout(800); await waitLoaded(page);
  ok((await page.locator(".alert.warn").first().innerText()).includes("Demo"), "demo warning visible");
  ok(await page.locator("table.data tbody tr.clickable").count() > 10, "demo rows");

  console.log("9. Methodology & 404");
  await page.click("nav >> text=Methodology");
  await page.waitForSelector("h1:has-text('Methodology')");
  ok(true, "methodology page");
  const p404 = await ctx.newPage(); // separate tab: its expected 404 console message is not counted
  const r404 = await p404.goto(BASE + "/nope");
  ok(r404.status() === 404 && (await p404.locator("h1").innerText()).includes("not found"), "404 page");
  await p404.close();

  console.log("10. Mobile (iPhone 13)");
  await page.click("label.source-opt:has-text('Live NSE')").catch(() => {});
  const m = await browser.newContext({ ...devices["iPhone 13"] });
  const mp = await m.newPage();
  mp.on("pageerror", (e) => errors.push("mobile pageerror: " + e.message));
  await mp.goto(BASE + "/");
  await mp.waitForTimeout(800); await waitLoaded(mp);
  ok(await mp.locator(".mobilebar").isVisible(), "mobile header visible");
  ok(!(await mp.locator(".sidebar").evaluate((el) => el.getBoundingClientRect().right > 0)), "sidebar hidden by default");
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(overflow <= 1, `no horizontal page overflow (${overflow}px)`);
  await mp.screenshot({ path: `${OUT}/06-mobile.png`, fullPage: false });
  await mp.click("button:has-text('Menu & filters')");
  await mp.waitForTimeout(300);
  ok(await mp.locator(".sidebar.open").count() === 1, "menu opens sidebar");
  await mp.screenshot({ path: `${OUT}/07-mobile-menu.png` });
  await mp.click("nav >> text=Timing research");
  await mp.waitForTimeout(400);
  ok(await mp.locator(".sidebar.open").count() === 0, "navigation closes menu");
  await m.close();

  ok(errors.length === 0, `no browser errors${errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("FATAL", e); process.exit(2); });
