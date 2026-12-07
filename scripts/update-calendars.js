require("dotenv").config();
const fs = require("fs");
const path = require("path");
const cheerio = require("cheerio");
const { fetch } = require("undici");
const {
  parsePdfBuffer,
  fetchWithOptionalProxy,
} = require("../lib/calendarParser");

const TARGET_URL =
  "http://www.prograd.uefs.br/modules/conteudo/conteudo.php?conteudo=6";
const OUTPUT_PATH = path.join(
  __dirname,
  "..",
  "client",
  "public",
  "calendars.json"
);

function extractPdfLinks(html) {
  const UEFS_BASE = "http://www.prograd.uefs.br/";
  const $ = cheerio.load(html);
  const urls = new Map();

  $("a[href$='.pdf']").each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    try {
      const abs = new URL(href, UEFS_BASE).toString();
      const title = $(el).text().trim() || abs.split("/").pop();
      urls.set(abs, title);
    } catch (_) {}
  });

  return Array.from(urls.entries()).map(([url, title]) => ({ title, url }));
}

function readExistingCache() {
  try {
    const raw = fs.readFileSync(OUTPUT_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (_) {
    return null;
  }
}

function inferFallbackYear(title) {
  const match = String(title || "").match(/\b(20\d{2})\b/);
  return match ? parseInt(match[1], 10) : undefined;
}

async function buildCalendarEntries(links, prevByUrl, forceReparse) {
  const entries = [];

  for (const { title, url } of links) {
    const prev = prevByUrl.get(url);
    const hasCachedEvents =
      prev && Array.isArray(prev.events) && prev.events.length > 0;
    const alreadyCheckedWithOcr = Boolean(prev && prev.parse_status);

    if (!forceReparse && (hasCachedEvents || alreadyCheckedWithOcr)) {
      console.log(
        `Reusing cached entry (${prev.events.length} events) for: ${title}`
      );
      entries.push({
        title,
        url,
        count: prev.events.length,
        events: prev.events,
        parsed_at: prev.parsed_at || null,
        ...(prev.parse_mode ? { parse_mode: prev.parse_mode } : {}),
        ...(prev.parse_status ? { parse_status: prev.parse_status } : {}),
      });
      continue;
    }

    console.log(`Downloading and parsing PDF for: ${title} (${url})`);
    try {
      const pdfRes = await fetchWithOptionalProxy(url, {
        accept: "application/pdf,*/*",
        timeout: 30000,
        fetchImpl: fetch,
      });
      const buffer = Buffer.from(await pdfRes.arrayBuffer());
      const { events, usedOcr, hasEmbeddedText } = await parsePdfBuffer(
        buffer,
        inferFallbackYear(title),
        { enableOcr: true }
      );

      const parse_mode = usedOcr ? "ocr" : "text";
      const parse_status =
        events.length > 0
          ? "ok"
          : !hasEmbeddedText
            ? "scanned_unparsed"
            : "empty";

      console.log(
        `Parsed ${events.length} event(s) (${parse_mode}) for: ${title}`
      );
      entries.push({
        title,
        url,
        count: events.length,
        events,
        parsed_at: new Date().toISOString(),
        parse_mode,
        parse_status,
      });
    } catch (err) {
      console.warn(`Failed to parse "${title}" (${url}): ${err.message}`);
      const fallbackEvents = hasCachedEvents ? prev.events : [];
      entries.push({
        title,
        url,
        count: fallbackEvents.length,
        events: fallbackEvents,
        parsed_at: prev?.parsed_at || null,
        parse_error: err.message,
      });
    }
  }

  return entries;
}

async function run() {
  const forceReparse =
    process.argv.includes("--force") || process.env.FORCE_REPARSE === "true";

  console.log("Starting UEFS calendar update...");
  const htmlRes = await fetchWithOptionalProxy(TARGET_URL, {
    accept: "text/html",
    timeout: 30000,
    fetchImpl: fetch,
  });
  const html = await htmlRes.text();
  const links = extractPdfLinks(html);

  if (!links.length) {
    throw new Error("No calendar PDF links extracted from UEFS page.");
  }

  console.log(`Found ${links.length} calendar PDF link(s).`);

  const existing = readExistingCache();
  const prevByUrl = new Map(
    (existing?.calendars || []).map((item) => [item.url, item])
  );

  const calendars = await buildCalendarEntries(links, prevByUrl, forceReparse);

  const stripMeta = (list) =>
    (list || []).map(
      ({ title, url, events, parse_error, parse_mode, parse_status }) => ({
        title,
        url,
        events,
        parse_error: parse_error || undefined,
        parse_mode: parse_mode || undefined,
        parse_status: parse_status || undefined,
      })
    );

  if (
    existing &&
    JSON.stringify(stripMeta(existing.calendars)) ===
      JSON.stringify(stripMeta(calendars))
  ) {
    console.log("No changes detected in calendars.json; skipping write.");
    return;
  }

  const payload = {
    source: "uefs",
    source_url: TARGET_URL,
    updated_at: new Date().toISOString(),
    calendars,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`Updated static cache at ${OUTPUT_PATH}.`);
}

if (require.main === module) {
  run().catch((error) => {
    console.error("Scraping/cache update failed:", error.message);
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  extractPdfLinks,
  buildCalendarEntries,
  run,
};
