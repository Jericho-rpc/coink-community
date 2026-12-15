"use client";

import { useTerminalTranslation } from "@/lib/i18n";
import React, { useEffect, useState } from "react";
import { useSessionStore } from "@/lib/session/SessionContext";
import { formatClock, formatDuration, VENUE_LABEL } from "@/lib/format";

// ─── Status bar ──────────────────────────────────────────────────
// Match the local clock used by the footprint cursor and trade tape.

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export default function StatusBar() {
  const t = useTerminalTranslation();
  const connections = useSessionStore((s) => s.connections);
  const selectedVenues = useSessionStore((s) => s.selectedVenues);
  const marketType = useSessionStore((s) => s.marketType);
  const session = useSessionStore((s) => s.session);
  const candles = useSessionStore((s) => s.candles.length);
  const now = useNow();
  const replay = useSessionStore((s) => s.replay);
  const restoredHistory = useSessionStore((s) => s.restoredHistory);

  const venues = marketType === "forex" ? (["finnhub-forex"] as const) : selectedVenues;
  const live = venues.filter((v) => connections[v]?.status === "live").length;
  const lag = session?.lastTradeLagMs ?? null;
  const lagTone = lag === null ? "" : lag < 250 ? "tone-buy" : lag < 1000 ? "tone-warn" : "tone-sell";

  return (
    <footer className="statusbar">
      <div className="statusbar-feeds">
        {replay && (
          <span className="feed" title={t("The live feed is disconnected while a recording plays back")}>
            <span className="status-dot stale" />
            {t("Replaying recorded data · live feed paused")}
          </span>
        )}
        {!replay && venues.map((venue) => {
          const conn = connections[venue];
          const status = conn?.status ?? "connecting";
          const error = conn?.error === "FX 需要 Finnhub 公开行情令牌" ? t("FX requires a Finnhub public market data token") : conn?.error && t(conn.error);
          return (
            <span
              key={venue}
              className="feed"
              title={`${t(VENUE_LABEL[venue] ?? venue)}: ${t(status)}${error ? ` — ${error}` : ""}${conn?.reconnectAttempts ? t(" · {0} reconnects", conn.reconnectAttempts) : ""}`}
            >
              <span className={`status-dot ${status}`} />
              {t(VENUE_LABEL[venue] ?? venue)}
              <em>{t(conn?.stateFlag ?? status)}</em>
            </span>
          );
        })}
        {!replay && venues.length > 1 && <strong>{t("{0}/{1} live", live, venues.length)}</strong>}
      </div>
      <div className="statusbar-meta">
        {!replay && restoredHistory && <span title={t("Offline gaps are unfilled")}>{t("Local history restored")}</span>}
        <span title={t("Exchange timestamp to local receive time for the latest print (includes clock skew)")}>
          {t("Feed lag")} <b className={lagTone}>{lag === null ? "—" : `${lag.toFixed(0)} ms`}</b>
        </span>
        <span>{t("Session")} <b>{session && now ? formatDuration(now - session.startTime) : "—"}</b></span>
        <span>{t("Candles")} <b>{candles + (session ? 1 : 0)}</b></span>
        <span className="statusbar-clock">
          {now ? formatClock(now) : "--:--:--"} <small>{new Intl.DateTimeFormat('en',{timeZoneName:'shortOffset'}).formatToParts(now??Date.now()).find(v=>v.type==='timeZoneName')?.value}</small>
        </span>
      </div>
    </footer>
  );
}
