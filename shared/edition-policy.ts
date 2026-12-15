/** Public edition policy never contains a provider endpoint, model ID, or key. */
export const HOSTED_MODEL_LABEL = 'Coink AI';
export const HOSTED_MODEL_INPUT_FIELDS = ['provider', 'baseUrl', 'model', 'apiKey', 'clearApiKey'] as const;
export type HostedModelPolicy = { mode: 'hosted'; canEdit: false; configured: boolean; available: boolean };
export type HostedCreditPolicy = {
  mode: 'invitation-beta'; chargingEnabled: false; paymentConfigured: false;
  creditConversionConfigured: false; betaAccess: true; balanceRequired: false;
  userChargeUnits: 0; unit: 'credits';
};

// Prices and credit conversion require a separate user decision. Environment
// switches cannot silently activate billing before that implementation exists.
export function hostedCreditPolicy(): HostedCreditPolicy {
  return { mode: 'invitation-beta', chargingEnabled: false, paymentConfigured: false,
    creditConversionConfigured: false, betaAccess: true, balanceRequired: false,
    userChargeUnits: 0, unit: 'credits' };
}
