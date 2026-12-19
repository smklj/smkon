import type { IntegrationProviderAdapter } from "../core/index.ts";
import { SOCIAL_2A_ADAPTERS } from "./social-2a.ts";
import { SOCIAL_2B_ADAPTERS } from "./social-2b.ts";
import { COMMERCE_2C_ADAPTERS } from "./commerce-2c.ts";
import { PAYMENTS_ADS_2D_ADAPTERS } from "./payments-ads-2d.ts";

export { SOCIAL_2A_ADAPTERS } from "./social-2a.ts";
export { SOCIAL_2B_ADAPTERS } from "./social-2b.ts";
export { COMMERCE_2C_ADAPTERS } from "./commerce-2c.ts";
export { PAYMENTS_ADS_2D_ADAPTERS } from "./payments-ads-2d.ts";

export const ALL_PROVIDER_ADAPTERS: readonly IntegrationProviderAdapter[] = [
  ...SOCIAL_2A_ADAPTERS,
  ...SOCIAL_2B_ADAPTERS,
  ...COMMERCE_2C_ADAPTERS,
  ...PAYMENTS_ADS_2D_ADAPTERS,
];
