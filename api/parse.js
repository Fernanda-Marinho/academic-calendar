const {
  parsePdfBuffer,
  fetchWithOptionalProxy,
} = require("../lib/calendarParser");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  try {
    const { url, title, debug } = req.query;
    if (!url) {
      res.status(400).json({ error: "Parâmetro 'url' é obrigatório" });
      return;
    }

    const pdfResponse = await fetchWithOptionalProxy(url, {
      accept: "application/pdf,*/*",
      timeout: 15000,
    });

    const buffer = Buffer.from(await pdfResponse.arrayBuffer());
    const yearMatch = String(title || "").match(/\b(20\d{2})\b/);
    const fallbackYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;
    const { rawText, events } = await parsePdfBuffer(buffer, fallbackYear);

    if (debug) {
      res.status(200).json({ rawText });
      return;
    }

    res.status(200).json({
      title: title || "Calendário",
      count: events.length,
      events,
    });
  } catch (err) {
    res.status(500).json({
      error: err.message,
      cause: err.cause ? String(err.cause) : undefined,
    });
  }
};
