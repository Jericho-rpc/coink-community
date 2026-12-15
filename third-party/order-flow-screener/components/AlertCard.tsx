"use client";

import { useTerminalTranslation } from "@/lib/i18n";
import { localizeAlertText } from "@/lib/alerts/localize";
import React from "react";
import { ALERT_RULE_LABEL, type AlertRuleId } from "@/lib/engine/alerts";
import type { LoggedAlert } from "@/lib/store/alertStore";
import { formatClock } from "@/lib/format";
import { Icon } from "@/components/ui/Icons";

const RULE_ICON: Record<AlertRuleId, () => React.ReactElement> = {
  vwapCross: Icon.Crosshair,
  valueAreaCross: Icon.Rows,
  volumeZ: Icon.Zap,
  stackedImbalance: Icon.Layers,
  blockPrint: Icon.Box,
  cvdDivergence: Icon.Diverge,
  liquidation: Icon.Flame,
  absorption: Icon.Shield,
  iceberg: Icon.Snowflake,
};

// One alert: rule glyph, a meta line (rule · symbol · time), the headline
// with its key figure, and a detail line. Used by the toasts and the log.
export function AlertCard({
  alert,
  variant,
  onDismiss,
  timerMs,
}: {
  alert: LoggedAlert;
  variant: "toast" | "log";
  onDismiss?: () => void;
  timerMs?: number;
}) {
  const t = useTerminalTranslation();
  const Glyph = RULE_ICON[alert.rule];
  return (
    <div className={`alert-card alert-${variant} tone-${alert.tone}`} title={localizeAlertText(alert.rule, alert.title, t)}>
      <span className="alert-glyph" aria-hidden>
        <Glyph />
      </span>
      <div className="alert-main">
        <div className="alert-meta">
          <span className="alert-rule">{t(ALERT_RULE_LABEL[alert.rule])}</span>
          <span>{alert.symbol}</span>
          {alert.replay && <span className="alert-replay">{t("Replay")}</span>}
          <time className="alert-time">{formatClock(alert.time)}</time>
        </div>
        <div className="alert-headline">
          <strong>{localizeAlertText(alert.rule, alert.headline, t)}</strong>
          {alert.figure && <span className="alert-figure">{alert.figure}</span>}
        </div>
        <div className="alert-detail">{localizeAlertText(alert.rule, alert.body, t)}</div>
      </div>
      {onDismiss && (
        <button type="button" className="alert-close" aria-label={t("Dismiss alert")} data-hint={t("Dismiss")} onClick={onDismiss}>
          <Icon.Close />
        </button>
      )}
      {timerMs !== undefined && <span className="alert-timer" style={{ animationDuration: `${timerMs}ms` }} aria-hidden />}
    </div>
  );
}
