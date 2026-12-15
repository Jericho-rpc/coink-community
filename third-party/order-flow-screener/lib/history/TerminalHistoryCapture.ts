import { historyPartition, type HistoryMarket, type TerminalHistory } from "./archive";
import type { HistoryStorage } from "./storage";

const WRITE_INTERVAL_MS = 4000;

type ActiveCapture = {
  key: string;
  storage: HistoryStorage;
  pending: Partial<TerminalHistory>;
};

export interface TerminalHistorySink {
  begin(market: HistoryMarket): void;
  append(data: Partial<TerminalHistory>): void;
  flush(): void;
  end(): void;
}

export class TerminalHistoryCapture implements TerminalHistorySink {
  private active: ActiveCapture | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly workspace: () => string,
    private readonly storageFactory: () => HistoryStorage | null,
    private readonly restore: (data: TerminalHistory, market: HistoryMarket) => void,
  ) {}

  begin(market: HistoryMarket): void {
    this.end();
    const storage = this.storageFactory();
    if (!storage) return;
    const capture: ActiveCapture = { key: historyPartition(this.workspace(), market), storage, pending: {} };
    this.active = capture;
    void storage.read(capture.key, Date.now()).then((data) => {
      if (this.active === capture) this.restore(data, market);
    }).catch(() => {});
  }

  append(data: Partial<TerminalHistory>): void {
    if (!this.active) return;
    const { pending } = this.active;
    if (data.flowBars?.length) (pending.flowBars ??= []).push(...data.flowBars.filter((bar) => bar.trades > 0));
    if (data.liquidations?.length) (pending.liquidations ??= []).push(...data.liquidations);
    if (data.oiPoints?.length) (pending.oiPoints ??= []).push(...data.oiPoints);
    // Late prints can amend finalized candles and their price-level Maps.
    if (data.candles?.length) (pending.candles ??= []).push(...structuredClone(data.candles));
    if (!this.timer && Object.values(pending).some((rows) => rows.length)) {
      this.timer = setTimeout(() => this.flush(), WRITE_INTERVAL_MS);
    }
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const capture = this.active;
    if (!capture || !Object.values(capture.pending).some((rows) => rows.length)) return;
    const { pending } = capture;
    capture.pending = {};
    void capture.storage.append(capture.key, pending, Date.now()).catch(() => {});
  }

  end(): void {
    this.flush();
    this.active = null;
  }
}
