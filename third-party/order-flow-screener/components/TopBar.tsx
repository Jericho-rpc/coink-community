"use client";

import { useTerminalTranslation } from "@/lib/i18n";
import { coinkMarket, forexAvailable, viewInCoink } from "@/lib/coink";
import { useFitDensity } from "@/hooks/useFitDensity";
import { useSessionStore } from "@/lib/session/SessionContext";
import type { PanelVisibility, Timeframe, ToolProfile, Venue, VenueSelection } from "@/lib/types/market";
import { FOREX_SYMBOLS } from "@/lib/config/venues";
import { THEME_OPTIONS, type Theme } from "@/lib/theme";
import { venueForMarket, venuesForSelection, venueSupports } from "@/lib/adapters/capabilities";
import { ALL_ASSETS, METALS, venuesWithData } from "@/lib/config/instruments";
import { FOREX_GROUPS } from "@/lib/config/venues";
import { AssetLogo, VenueLogo } from "@/components/AssetLogo";
import { Picker, type PickerOption } from "@/components/ui/Picker";
import { useUIStore } from "@/lib/store/uiStore";
import { Icon } from "@/components/ui/Icons";
import { Menu, MenuCheckbox, MenuSection, Segmented, Select } from "@/components/ui/Primitives";
import AlertsMenu from "@/components/AlertsMenu";
import RecordingsMenu from "@/components/RecordingsMenu";
import ExportMenu from "@/components/ExportMenu";
import LayoutMenu from "@/components/LayoutMenu";
import { useLayoutStore } from "@/lib/store/layoutStore";
import { isGridPanelId } from "@/lib/layout/gridPanels";

const TIMEFRAMES: { value: Timeframe; label: string }[] = [
  { value: "1m", label: "1m" }, { value: "5m", label: "5m" }, { value: "15m", label: "15m" },
  { value: "30m", label: "30m" }, { value: "1h", label: "1H" }, { value: "4h", label: "4H" },
];
const PROFILES: { value: ToolProfile; label: string; title: string }[] = [
  { value: "order-flow", label: "Order Flow", title: "Footprint, tape, CVD and volume z-score" },
  { value: "liquidity", label: "Liquidity", title: "Order book, depth, imbalance and traded-volume heatmap" },
  { value: "volatility", label: "Volatility", title: "Realized volatility, volume z-score and tape" },
];
const VENUES: Record<"perpetual" | "spot", { value: Venue; label: string }[]> = {
  perpetual: [
    { value: "binance-futures", label: "Binance" }, { value: "bybit-futures", label: "Bybit" },
    { value: "okx-futures", label: "OKX" }, { value: "hyperliquid", label: "Hyperliquid" },
    { value: "bitget-futures", label: "Bitget" }, { value: "deribit", label: "Deribit" },
    { value: "gate-futures", label: "Gate" },
    { value: "kucoin-futures", label: "KuCoin" },
    { value: "kraken-futures", label: "Kraken" },
    { value: "htx-futures", label: "HTX" },
  ],
  spot: [
    { value: "binance-spot", label: "Binance" }, { value: "coinbase-spot", label: "Coinbase" },
    { value: "okx-spot", label: "OKX" }, { value: "bybit-spot", label: "Bybit" }, { value: "bitget-spot", label: "Bitget" },
    { value: "gate-spot", label: "Gate" },
    { value: "kucoin-spot", label: "KuCoin" },
    { value: "kraken-spot", label: "Kraken" },
    { value: "htx-spot", label: "HTX" },
  ],
};
const PANEL_ITEMS: { key: keyof PanelVisibility; label: string; hint: string; group: "Chart" | "Studies" | "Sidebar" }[] = [
  { key: "volumeProfile", label: "Session profile", hint: "Volume by price beside the footprint", group: "Chart" },
  { key: "heatmap", label: "Traded-volume heatmap", hint: "Executed volume by price", group: "Chart" },
  { key: "cvd", label: "Cumulative delta", hint: "CVD with price overlay", group: "Studies" },
  { key: "volumeZ", label: "Volume z-score", hint: "Unusual participation", group: "Studies" },
  { key: "openInterest", label: "Open interest", hint: "OI with price and regime (perps)", group: "Studies" },
  { key: "liquidations", label: "Liquidations", hint: "Forced longs / shorts per bucket (perps)", group: "Studies" },
  { key: "venues", label: "Venues", hint: "Price, flow and lead / lag by venue", group: "Studies" },
  { key: "volatility", label: "Realized volatility", hint: "RV, ATR, Parkinson", group: "Studies" },
  { key: "depthOfMarket", label: "Market depth", hint: "Cumulative liquidity curve", group: "Studies" },
  { key: "orderBook", label: "Order book", hint: "Price ladder", group: "Sidebar" },
  { key: "obi", label: "Book imbalance", hint: "OBI gauge and history", group: "Sidebar" },
  { key: "timeSales", label: "Time & sales", hint: "Executed prints", group: "Sidebar" },
];

export default function TopBar() {
  const t = useTerminalTranslation();
  // 0: full labels · 1: icon-only tools · 2: compact Contribute · 3: two rows.
  const { ref: topbarRef } = useFitDensity<HTMLElement>(3);
  const symbol = useSessionStore((s) => s.symbol);
  const venue = useSessionStore((s) => s.venue);
  const selected = useSessionStore(s=>s.selectedVenues);
  const subset = venue.startsWith('all-') && selected.length < venuesWithData(symbol, venue==='all-perps'?'perpetual':'spot').length;
  const marketType = useSessionStore((s) => s.marketType);
  const timeframe = useSessionStore((s) => s.timeframe);
  const setSymbol = useSessionStore((s) => s.setSymbol);
  const setVenue = useSessionStore((s) => s.setVenue);
  const setSelectedVenues = useSessionStore((s) => s.setSelectedVenues);
  const setMarketType = useSessionStore((s) => s.setMarketType);
  const setTimeframe = useSessionStore((s) => s.setTimeframe);
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const panels = useUIStore((s) => s.panels);
  const toolProfile = useUIStore((s) => s.toolProfile);
  const setToolProfile = useUIStore((s) => s.setToolProfile);
  const setPanelVisible = useUIStore((s) => s.setPanelVisible);
  const layoutMode = useLayoutStore((s) => s.mode);
  const gridLayout = useLayoutStore((s) => s.layout);
  const addGridPanel = useLayoutStore((s) => s.addPanel);
  const removeGridPanel = useLayoutStore((s) => s.removePanel);
  // During a replay the market is fixed by the recording.
  const replaying = useSessionStore((s) => s.replay !== null);

  const isForex = marketType === "forex";
  const coinkSpotSource = venue === "binance-spot" ? "binance" : venue === "okx-spot" ? "okx" : venue === "bybit-spot" ? "bybit" : undefined;
  // Metals picked from the FX list open their aggregated perpetual (real order flow).
  const METAL_PREFIX = "metal:";
  const coinOption = (asset: (typeof ALL_ASSETS)[number], kind: "perpetual" | "spot"): PickerOption<string> => {
    const value = `${asset.base}USDT`;
    const venues = venuesWithData(value, kind).length;
    return {
      value,
      label: asset.kind === "metal" ? `${asset.base}/USDT` : value,
      sub: asset.name,
      // Common spellings: "BTCUSD", and for metals "XAUUSD" / "XAUSD".
      keywords: `${asset.base} ${asset.name} ${asset.base}USD${asset.kind === "metal" ? ` ${asset.base}SD` : ""}`,
      icon: <AssetLogo symbol={value} size={22} />,
      group: asset.kind === "metal" ? t("Metals") : t("Crypto"),
      trailing: t(venues === 1 ? "{0} venue" : "{0} venues", venues),
    };
  };
  const instrumentOptions: PickerOption<string>[] = isForex
    ? [
        ...FOREX_SYMBOLS.map((pair) => ({
          value: pair,
          label: pair,
          sub: FOREX_GROUPS[pair] === "Majors" ? t("Major") : t("Cross / exotic"),
          icon: <AssetLogo symbol={pair} size={22} />,
          group: t(FOREX_GROUPS[pair] === "Majors" ? "FX majors" : "FX crosses & exotics"),
        })),
        ...METALS.map((metal) => ({
          value: `${METAL_PREFIX}${metal.base}USDT`,
          label: `${metal.base}/USD`,
          sub: t("{0} · perpetual order flow", metal.name),
          keywords: `${metal.base} ${metal.name} ${metal.base}USD ${metal.base}USDT ${metal.base}SD`,
          icon: <AssetLogo symbol={`${metal.base}USDT`} size={22} />,
          group: t("Metals"),
          trailing: t("{0} venues", metal.perp.length),
        })),
      ]
    : ALL_ASSETS.filter((asset) => venuesWithData(`${asset.base}USDT`, marketType).length > 0).map((asset) =>
        coinOption(asset, marketType === "spot" ? "spot" : "perpetual")
      );
  const venueOptions = marketType === "perpetual" || marketType === "spot" ? VENUES[marketType] : [];
  const aggregateValue: VenueSelection = marketType === "perpetual" ? "all-perps" : "all-spot";

  const aggregateFor = (sym: string) =>
    venueOptions.filter((v) => venueSupports(v.value, sym, marketType)).map((v) => v.value);

  const chooseSymbol = (next: string) => {
    if (next.startsWith(METAL_PREFIX)) {
      // From FX: switch to the metal's aggregated perpetual across every venue that trades it.
      const metal = next.slice(METAL_PREFIX.length);
      setMarketType("perpetual");
      setSymbol(metal);
      setVenue("all-perps");
      setSelectedVenues([...venuesWithData(metal, "perpetual")]);
      return;
    }
    setSymbol(next);
    if (isForex) return;
    if (venue === aggregateValue) setSelectedVenues(aggregateFor(next));
    else if (!venueSupports(venue as Venue, next, marketType)) {
      // The current exchange doesn't list this coin: fall back to the first one that does.
      const fallback = venueOptions.find((v) => venueSupports(v.value, next, marketType));
      if (fallback) setVenue(fallback.value);
    }
  };

  // A single exchange keeps its market switch honest: Perp/Spot is disabled when
  // that exchange has no such market, or doesn't list the current coin in it.
  const venueLabel = (v: Venue) => [...VENUES.perpetual, ...VENUES.spot].find((o) => o.value === v)?.label ?? v;
  const singleVenue = !isForex && venue !== "all-perps" && venue !== "all-spot" ? (venue as Venue) : null;
  const marketBlocked = (target: "perpetual" | "spot"): string | undefined => {
    if (!singleVenue || marketType === target) return undefined;
    const kind = t(target === "spot" ? "spot" : "perpetual");
    const counterpart = venueForMarket(singleVenue, target);
    if (!counterpart) return t("{0} has no {1} market", venueLabel(singleVenue), kind);
    if (!venueSupports(counterpart, symbol, target)) return t("{0} has no {1} {2} market", venueLabel(singleVenue), symbol.replace(/USDT$/, ""), kind);
    return undefined;
  };
  const perpBlocked = marketBlocked("perpetual");
  const spotBlocked = marketBlocked("spot");

  // Exchanges with only the other market, shown disabled so the gap is visible.
  const otherMarketOnly =
    marketType === "spot" ? VENUES.perpetual.filter((v) => !venueForMarket(v.value, "spot"))
    : marketType === "perpetual" ? VENUES.spot.filter((v) => !venueForMarket(v.value, "perpetual"))
    : [];

  const venuePickerOptions: PickerOption<VenueSelection>[] = [
    {
      value: aggregateValue,
      label: subset ? t("Aggregated · {0} venues",selected.length) : marketType === "perpetual" ? t("All perps") : t("All spot"),
      sub: t("Aggregated · {0} venues", subset?selected.length:aggregateFor(symbol).length),
      icon: <VenueLogo venue={aggregateValue} size={20} />,
    },
    ...venueOptions.map((v) => ({
      value: v.value as VenueSelection,
      label: v.label,
      sub: venueSupports(v.value, symbol, marketType) ? (marketType === "perpetual" ? t("Perpetual") : t("Spot")) : t("No {0} market", symbol),
      disabled: !venueSupports(v.value, symbol, marketType),
      icon: <VenueLogo venue={v.value} size={20} />,
    })),
    ...otherMarketOnly.map((v) => ({
      value: v.value as VenueSelection,
      label: v.label,
      sub: marketType === "spot" ? t("Perpetuals only") : t("Spot only"),
      disabled: true,
      icon: <VenueLogo venue={v.value} size={20} />,
    })),
  ];

  const chooseVenue = (next: VenueSelection) => {
    setVenue(next);
    if (next === aggregateValue) {
      setSelectedVenues(aggregateFor(symbol));
    }
  };

  return (
    <header className="topbar" ref={topbarRef}>
      <span className="brand" aria-label={t("Order Flow Terminal")}>
        <strong>Coink</strong>
      </span>

      <fieldset className="topbar-market" disabled={replaying} title={replaying ? t("Exit the replay to change the market") : undefined}>
      <div className="topbar-group">
        <Segmented
          value={marketType}
          onChange={(next) => {
            if (next === marketType) return;
            setMarketType(next);
            if (next === "forex") setSymbol("EUR/USD");
            else if (isForex || venuesWithData(symbol, next).length === 0) {
              setSymbol("BTCUSDT");
              // An aggregate was resolved for the old coin; resolve it for BTC.
              if (venue === "all-perps" || venue === "all-spot") {
                const aggregate = next === "perpetual" ? "all-perps" : "all-spot";
                setSelectedVenues(venuesForSelection(aggregate, next, "BTCUSDT"));
              }
            }
          }}
          options={[
            { value: "perpetual", label: t("Perp"), title: perpBlocked ?? t("Crypto perpetual futures"), disabled: !!perpBlocked },
            { value: "spot", label: t("Spot"), title: spotBlocked ?? t("Crypto spot"), disabled: !!spotBlocked },
            { value: "forex", label: "FX", title: forexAvailable ? t("Foreign exchange quote proxy") : t("FX requires a Finnhub public market data token"), disabled: !forexAvailable },
          ]}
          ariaLabel={t("Market")}
        />
      </div>

      <div className="topbar-group">
        <Picker
          searchable
          className="instrument-picker"
          value={symbol}
          options={instrumentOptions}
          onChange={chooseSymbol}
          ariaLabel={t("Instrument")}
          width={300}
        />
        {!isForex && (
          <Picker
            value={venue}
            options={venuePickerOptions}
            onChange={chooseVenue}
            ariaLabel={t("Venue")}
            width={260}
          />
        )}
      </div>

      <div className="topbar-group">
        <Segmented accent value={timeframe} onChange={setTimeframe} options={TIMEFRAMES} ariaLabel={t("Candle interval")} />
      </div>
      </fieldset>

      <div className="topbar-spacer" />

      <div className="topbar-group topbar-tools">
        <AlertsMenu />
        <RecordingsMenu />
        <ExportMenu />
        {marketType === "spot" && !replaying && coinkSpotSource && /^[A-Z0-9]{2,22}USDT$/.test(symbol) && venueSupports(`${coinkSpotSource}-spot`, symbol, "spot") && (
          <button type="button" className="ui-button" onClick={() => viewInCoink(symbol, timeframe, coinkSpotSource)} title={t("Open this exchange's USDT spot market in Coink")}>{t("Analyze in Coink")}</button>
        )}
      </div>

      <div className="topbar-group">
        {layoutMode === "classic" && <Segmented value={toolProfile} onChange={setToolProfile} options={PROFILES.map((profile) => ({ ...profile, label: t(profile.label), title: t(profile.title) }))} ariaLabel={t("Workspace")} />}
        <LayoutMenu />
        <Menu hint={t("Panels")} label={<><Icon.Layout /><span className="hide-compact">{t("Panels")}</span></>}>
          {(["Chart", "Studies", "Sidebar"] as const).map((group) => (
            <MenuSection key={group} title={t(group)}>
              {PANEL_ITEMS.filter((item) => item.group === group).map((item) => (
                <MenuCheckbox
                  key={item.key}
                  checked={layoutMode === "grid" && isGridPanelId(item.key) ? gridLayout.some((g) => g.i === item.key) : panels[item.key]}
                  onChange={(checked) => {
                    // In grid mode panels are placed on (or removed from) the grid.
                    if (layoutMode === "grid" && isGridPanelId(item.key)) {
                      if (checked) addGridPanel(item.key);
                      else removeGridPanel(item.key);
                    } else setPanelVisible(item.key, checked);
                  }}
                  label={t(item.label)}
                  hint={t(item.hint)}
                />
              ))}
            </MenuSection>
          ))}
        </Menu>
        {/* CoinK controls the embedded palette via the host's sun/moon button. */}
        {!coinkMarket() && <Select className="theme-select" value={theme} onChange={(e) => setTheme(e.target.value as Theme)} aria-label={t("Theme")}>
          {THEME_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
        </Select>}
      </div>

      <span className="topbar-break" aria-hidden />
    </header>
  );
}
