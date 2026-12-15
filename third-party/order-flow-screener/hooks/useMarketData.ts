"use client";

import { useEffect } from "react";
import { useMarketSession, useSessionStore } from "@/lib/session/SessionContext";
import { terminalStorageKey } from '@/lib/coink';

// ─── Hook: useMarketData ─────────────────────────────────────────
// Subscribes to live exchange data whenever symbol/venue/timeframe changes.
// Handles cleanup on unmount or setting change.

export function useMarketData() {
  const symbol = useSessionStore((s) => s.symbol);
  const venue = useSessionStore((s) => s.venue);
  const marketType = useSessionStore((s) => s.marketType);
  const timeframe = useSessionStore((s) => s.timeframe);
  const tickSize = useSessionStore((s) => s.tickSize);
  const imbalanceThreshold = useSessionStore((s) => s.imbalanceThreshold);
  const selectedVenues = useSessionStore((s) => s.selectedVenues);
  const session = useMarketSession();
  const replay = useSessionStore(s => Boolean(s.replay));
  useEffect(() => {
    if (replay || marketType === 'forex') return;
    try {
      localStorage.setItem(terminalStorageKey('market-selection-v1'), JSON.stringify({symbol, venue, marketType, timeframe, selectedVenues}));
    } catch { /* Private browsing may disable persistence. */ }
  }, [symbol, venue, marketType, timeframe, selectedVenues, replay]);

  useEffect(() => {
    session.manager.subscribe(
      venue,
      symbol,
      marketType,
      timeframe,
      tickSize,
      imbalanceThreshold,
      selectedVenues
    );

    return () => {
      // Don't disconnect on every re-render; manager handles de-duplication
    };
  }, [session, symbol, venue, marketType, timeframe, tickSize, imbalanceThreshold, selectedVenues]);
}
