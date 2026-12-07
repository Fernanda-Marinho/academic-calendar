import React, { useEffect, useState } from "react";

const pad = (n) => String(n).padStart(2, "0");
const escapeICS = (text) =>
  String(text)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");

function buildICS(events, calName) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//UEFS Calendar to ICS//PT-BR",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeICS(calName)}`,
  ];

  const now = new Date();
  const dtstamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(
    now.getUTCDate(),
  )}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

  events.forEach((ev, idx) => {
    const startDateStr = `${ev.y}${pad(ev.m)}${pad(ev.d)}`;
    const endDateStr = `${ev.endY}${pad(ev.endM)}${pad(ev.endD)}`;
    const uid = `${startDateStr}-${idx}-${Math.random().toString(36).slice(2)}@uefs-calendar-ics`;

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART;TZID=America/Bahia:${startDateStr}T090000`);
    lines.push(`DTEND;TZID=America/Bahia:${endDateStr}T100000`);
    lines.push(`SUMMARY:${escapeICS(ev.title)}`);
    lines.push("BEGIN:VALARM");
    lines.push("ACTION:DISPLAY");
    lines.push("DESCRIPTION:Lembrete");
    lines.push("TRIGGER:-PT30M");
    lines.push("END:VALARM");
    lines.push("END:VEVENT");
  });

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export default function App() {
  const [calendars, setCalendars] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [status, setStatus] = useState("");
  const [step, setStep] = useState("list");
  const [downloadHref, setDownloadHref] = useState("");
  const [downloadName, setDownloadName] = useState("");
  const [selectedCalendar, setSelectedCalendar] = useState(null);

  useEffect(() => {
    loadCalendars();
  }, []);

  useEffect(() => {
    return () => {
      if (downloadHref) URL.revokeObjectURL(downloadHref);
    };
  }, [downloadHref]);

  async function fetchCalendarsPayload() {
    const endpoints = ["/calendars.json", "/api/calendars"];
    let lastError;

    for (const endpoint of endpoints) {
      try {
        const res = await fetch(endpoint, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) {
          const msg = [data.error, data.details].filter(Boolean).join(": ");
          throw new Error(msg || "Erro ao carregar calendários");
        }
        return data;
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error("Erro ao carregar calendários");
  }

  async function loadCalendars() {
    setStatus("Carregando lista de calendários...");
    try {
      const data = await fetchCalendarsPayload();
      const list = data.calendars || [];
      setCalendars(list);
      setUpdatedAt(data.updated_at || null);
      setStatus(
        list.length === 0
          ? "Nenhum calendário em cache ainda. Execute a atualização para coletar os dados."
          : ""
      );
    } catch (err) {
      setCalendars([]);
      setUpdatedAt(null);
      setStatus(`Erro ao carregar lista: ${err.message}`);
    }
  }

  function finishWithEvents(events, title) {
    const icsContent = buildICS(events, title);
    const blob = new Blob([icsContent], { type: "text/calendar" });
    const href = URL.createObjectURL(blob);
    setDownloadHref(href);
    setDownloadName(`${title.replace(/[^\w\d]+/g, "_")}.ics`);
    setStatus(
      `${events.length} evento(s) encontrados. Baixe o arquivo e importe no Google Agenda.`
    );
    setStep("result");
  }

  async function handleCalendarClick(cal) {
    setSelectedCalendar(cal);
    setStep("status");
    if (Array.isArray(cal.events) && cal.events.length > 0) {
      finishWithEvents(cal.events, cal.title);
      return;
    }

    if (cal.parse_status === "scanned_unparsed") {
      setStatus(
        "Este PDF da UEFS é uma imagem escaneada e não foi possível extrair eventos automaticamente nem via OCR."
      );
      return;
    }

    if (cal.parse_status === "empty") {
      setStatus(
        "Nenhum evento foi encontrado nesse PDF. O formato da tabela é diferente do esperado :("
      );
      return;
    }

    setStatus(`Lendo "${cal.title}"...`);
    try {
      const res = await fetch(
        `/api/parse?url=${encodeURIComponent(cal.url)}&title=${encodeURIComponent(
          cal.title
        )}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao processar PDF");
      if (!data.events || data.events.length === 0) {
        throw new Error(
          "Nenhum evento foi encontrado nesse PDF. O formato pode ser diferente do esperado :("
        );
      }
      finishWithEvents(data.events, cal.title);
    } catch (err) {
      setStatus(`Erro: ${err.message}`);
      setStep("status");
    }
  }

  return (
    <div className="app">
      <header>
        <h1>Calendário Acadêmico UEFS</h1>
        <p>
          Escolha um calendário, baixe o arquivo <code>.ics</code> e importe no
          Google Agenda.
        </p>
      </header>

      <main>
        {step === "list" && (
          <section id="list-section">
            <h2>1. Escolha o calendário</h2>
            <ul id="calendar-list">
              {calendars.length === 0 ? (
                <li className="calendar-item" style={{ cursor: "default" }}>
                  {status || "Nenhum calendário disponível."}
                </li>
              ) : (
                calendars.map((cal, index) => (
                  <li
                    key={index}
                    className="calendar-item"
                    onClick={() => handleCalendarClick(cal)}
                  >
                    <span>{cal.title}</span>
                    <span className="arrow">›</span>
                  </li>
                ))
              )}
            </ul>
          </section>
        )}

        {step === "status" && (
          <section id="status-section">
            <h2>2. Gerando eventos...</h2>
            <p id="status-text">{status}</p>
            {selectedCalendar?.url &&
              status !== `Lendo "${selectedCalendar.title}"...` && (
                <p>
                  <a
                    href={selectedCalendar.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir PDF original da UEFS ↗
                  </a>
                </p>
              )}
            <button id="back-button" onClick={() => setStep("list")}>
              Voltar
            </button>
          </section>
        )}

        {step === "result" && (
          <section id="result-section">
            <h2>3. Pronto!</h2>
            <p id="result-text">{status}</p>
            <a
              id="download-link"
              className="button"
              href={downloadHref}
              download={downloadName}
            >
              ⬇️ Baixar arquivo .ics
            </a>
            <button id="back-button" onClick={() => setStep("list")}>
              Voltar
            </button>
          </section>
        )}
      </main>

      <footer>
        <p>Desenvolvido por: Fernanda Marinho</p>
        {updatedAt && (
          <p>
            Última atualização:{" "}
            {new Date(updatedAt).toLocaleDateString("pt-BR")}
          </p>
        )}
      </footer>
    </div>
  );
}
