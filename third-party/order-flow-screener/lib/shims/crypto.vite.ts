function unavailable(): never { throw new Error('Order Flow uses public market data only'); }
export const createHmac = unavailable;
export const createHash = unavailable;
export const createSign = unavailable;
export const createPrivateKey = unavailable;
export const randomBytes = unavailable;
export default { createHmac, createHash, createSign, createPrivateKey, randomBytes };
