import { ORDER_FLOW_TERMINAL_MESSAGE, type OrderFlowTerminalContext } from '../../../shared/order-flow-terminal';

let context: OrderFlowTerminalContext | undefined;

export function configureCoinkTerminal(value: OrderFlowTerminalContext) {
  if (context) throw new Error('Order flow terminal already has a workspace');
  context = Object.freeze({ ...value });
}

export const coinkMarket = () => context;
export const forexToken = import.meta.env?.VITE_COINK_FINNHUB_PUBLIC_TOKEN?.trim();
export const forexAvailable = Boolean(forexToken);

export function terminalStorageKey(key: string) {
  return `coink:order-flow:${context?.workspace ?? 'local'}:${key}`;
}

export function viewInCoink(symbol: string, interval: string, source: NonNullable<OrderFlowTerminalContext['source']>) {
  window.parent.postMessage({ type: ORDER_FLOW_TERMINAL_MESSAGE, action: 'view-spot', symbol, interval, source }, window.location.origin);
}
