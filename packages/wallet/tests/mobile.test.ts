import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileDevice, walletTransport, dappLinks, mobileDestination } from '../mobileWallet.ts';
import { walletIssue } from '../browserWallet.ts';
import { appPageContentSecurityPolicy } from '../../../shared/order-flow-terminal.ts';

test('phones and touch iPads use native wallets, desktop browsers keep injected discovery', () => {
  for (const userAgent of ['iPhone; CPU iPhone OS 17', 'Mozilla/5.0 (Linux; Android 15)', 'iPad']) {
    assert.equal(mobileDevice({ platform: '', userAgent, maxTouchPoints: 0 }), true);
  }
  assert.equal(mobileDevice({ userAgent: 'Safari', platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(mobileDevice({ userAgent: 'Safari', platform: 'MacIntel', maxTouchPoints: 0 }), false);
  const project = 'abc1'.repeat(8);
  assert.equal(walletTransport(false, false, project).kind, 'desktop');
  assert.equal(walletTransport(true, true, project).kind, 'injected');
  assert.equal(walletTransport(true, false, project).kind, 'relay');
  for (const invalid of [undefined, 'extension-metadata-only', '', '0'.repeat(32)]) {
    assert.equal(walletTransport(true, false, invalid).kind, 'dapp');
  }
});

test('mobile app handoff strips callbacks, queries, hashes and private workspace routes', () => {
  const original = new URL('https://example.org/data?order=not-for-wallet#anything');
  const clean = new URL('https://example.org/data');
  assert.deepEqual(dappLinks(original), dappLinks(clean));
  assert.deepEqual(dappLinks(new URL('https://example.org/oauth/callback?code=private')), dappLinks(clean));
  assert.equal(mobileDestination(new URL('https://example.org/ai?open=research')), 'https://example.org/ai');
  for (const addr of ['http://127.0.0.1:5173', 'https://localhost/', 'https://[::1]', 'https://user@example.org/']) {
    assert.deepEqual(dappLinks(new URL(addr)), []);
  }
  const entries = dappLinks(original);
  const binance = new URL(entries.find(x => x.name==='Binance Wallet')!.href);
  const app = new URL(atob(binance.searchParams.get('_dp')!));
  assert.equal(atob(app.searchParams.get('startPageQuery')!), 'url=https://example.org/data&defaultChainId=8453');
  const okx = new URL(entries.find(x => x.name==='OKX Wallet')!.href);
  assert.equal(new URL(okx.searchParams.get('deeplink')!).searchParams.get('dappUrl'), 'https://example.org/data');
  assert.ok(entries.every(x => new URL(x.href).protocol === 'https:'));
});

test('explicit cancellation, pending requests and elapsed proposals remain distinct', () => {
  assert.equal(walletIssue({cause:{code:5000}}), 'WALLET_REJECT');
  assert.equal(walletIssue({code:4001}), 'WALLET_REJECT');
  assert.equal(walletIssue({cause:{code:-32002}}), 'WALLET_PENDING_CONNECTION');
  assert.equal(walletIssue({cause:{message:'Proposal expired'}}), 'WALLET_TIMEOUT');
});

test('only the workspace allows mobile relay transport, not the terminal frame or scripts', () => {
  const main = appPageContentSecurityPolicy(false, true);
  assert.match(main, /connect-src [^;]*wss:\/\/relay\.walletconnect\.org/);
  assert.match(main, /frame-src [^;]*https:\/\/verify\.walletconnect\.com/);
  assert.match(main, /frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.doesNotMatch(main, /script-src [^;]*walletconnect/);
  assert.doesNotMatch(appPageContentSecurityPolicy(true), /walletconnect/);
});
