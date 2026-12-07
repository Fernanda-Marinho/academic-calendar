const fs = require("fs");
const path = require("path");

function resolveCachePath() {
  const candidates = [
    path.join(__dirname, "..", "client", "public", "calendars.json"),
    path.join(process.cwd(), "client", "public", "calendars.json"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");

  try {
    const raw = await fs.promises.readFile(resolveCachePath(), "utf8");
    const payload = JSON.parse(raw);

    return res.status(200).json({
      calendars: Array.isArray(payload.calendars) ? payload.calendars : [],
      source: payload.source || "uefs",
      source_url: payload.source_url || null,
      updated_at: payload.updated_at || null,
    });
  } catch (err) {
    console.error("Failed to read calendars cache:", err.message);
    return res.status(500).json({
      calendars: [],
      error: "Falha ao ler cache estático de calendários",
      details: err.message,
    });
  }
};
