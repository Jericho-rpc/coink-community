"use client";

import { useTerminalTranslation, type TerminalTranslation } from "@/lib/i18n";
import React, { useMemo } from "react";
import { useSessionStore } from "@/lib/session/SessionContext";
import { useMarketNow } from "@/hooks/useMarketNow";
import { venueSummary } from "@/lib/engine/venues";
import { formatCompact, formatPriceValue, formatSigned, priceDecimals, VENUE_LABEL } from "@/lib/format";
import { VenueLogo } from "@/components/AssetLogo";
import { Icon } from "@/components/ui/Icons";
import { Panel, Stat } from "@/components/ui/Primitives";

// ─── Cross-venue ─────────────────────────────────────────────────
// Each venue's price against the others, its share of the last minute's
// volume and delta, and whether its price tends to move first.

function leadLabel(ms: number | null, t: TerminalTranslation): string {
  if (ms === null) return "—";
  if (ms === 0) return t("in sync");
  return ms > 0 ? t("leads {0} ms", ms) : t("lags {0} ms", -ms);
}

export default function VenuesPanel() {
  const t = useTerminalTranslation();
  const buckets = useSessionStore((s) => s.venueBuckets);
  const selected = useSessionStore((s) => s.selectedVenues);
  const tickSize = useSessionStore((s) => s.tickSize);
  const now = useMarketNow(1000);

  const summary = useMemo(() => (now ? venueSummary(buckets, now) : { stats: [], leader: null }), [buckets, now]);
  const decimals = priceDecimals(tickSize, summary.stats[0]?.last);
  const maxShare = Math.max(0.01, ...summary.stats.map((s) => s.share));
  const leader = summary.leader;

  return (
    <Panel
      title={t("Venues")} icon={<Icon.Network />}
      subtitle={selected.length > 1 ? t("price, flow and lead / lag by venue") : t("needs two or more venues")}
      value={leader ? <span className="tone-accent">{t("{0} leads", t(VENUE_LABEL[leader.venue] ?? leader.venue))}</span> : undefined}
      className="venues-panel"
      footer={
        <div className="study-stats">
          <Stat
            label={t("Leader")}
            value={leader ? t(VENUE_LABEL[leader.venue] ?? leader.venue) : "—"}
            sub={leader ? `${leader.leadMs} ms · ρ ${leader.leadCorr!.toFixed(2)}` : t("no clear lead")}
            tone={leader ? "accent" : "muted"}
            title={t("Venue whose 250 ms price changes best predict the other venues' (lagged correlation over the last 2.5 minutes)")}
          />
          <Stat
            label={t("Widest gap")}
            value={summary.stats.length > 1 ? `${Math.max(...summary.stats.map((s) => Math.abs(s.premiumBps))).toFixed(1)} bp` : "—"}
            sub={t("vs median venue")}
            title={t("Largest distance of any venue's last price from the median venue price")}
          />
        </div>
      }
    >
      {selected.length < 2 ? (
        <div className="empty-state">{t("Choose All perps or All spot to compare venues.")}</div>
      ) : summary.stats.length === 0 ? (
        <div className="empty-state">{t("Waiting for trades…")}</div>
      ) : (
        <div className="venues-table" role="table" aria-label={t("Venue comparison")}>
          <div className="venues-row venues-head" role="row">
            <span role="columnheader">{t("Venue")}</span>
            <span role="columnheader">{t("Last")}</span>
            <span role="columnheader" title={t("Last price vs the median venue, basis points")}>{t("vs mid")}</span>
            <span role="columnheader" title={t("Share of the last minute's volume")}>{t("Vol 1m")}</span>
            <span role="columnheader" title={t("Aggressive buy − sell volume over the last minute")}>Δ 1m</span>
            <span role="columnheader" title={t("Lag at which this venue's price changes best match the other venues'")}>{t("Lead")}</span>
          </div>
          {summary.stats.map((s) => (
            <div key={s.venue} className={`venues-row ${leader?.venue === s.venue ? "is-leader" : ""}`} role="row">
              <span className="venues-name" role="cell">
                <VenueLogo venue={s.venue} size={16} />
                {t(VENUE_LABEL[s.venue] ?? s.venue)}
              </span>
              <span role="cell">{formatPriceValue(s.last, decimals)}</span>
              <span role="cell" className={Math.abs(s.premiumBps) < 0.5 ? "tone-muted" : s.premiumBps > 0 ? "tone-buy" : "tone-sell"}>
                {s.premiumBps >= 0 ? "+" : ""}{s.premiumBps.toFixed(1)}
              </span>
              <span role="cell" className="venues-share" title={t("{0} traded", formatCompact(s.volume, 3))}>
                <i style={{ width: `${(s.share / maxShare) * 100}%` }} />
                <b>{(s.share * 100).toFixed(0)}%</b>
              </span>
              <span role="cell" className={s.delta >= 0 ? "tone-buy" : "tone-sell"}>{formatSigned(s.delta)}</span>
              <span
                role="cell"
                className={s.leadMs !== null && s.leadMs > 0 ? "tone-accent" : "tone-muted"}
                title={s.leadCorr !== null ? t("Correlation {0} at this lag", s.leadCorr.toFixed(2)) : t("Not enough co-movement to estimate")}
              >
                {leadLabel(s.leadMs, t)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
