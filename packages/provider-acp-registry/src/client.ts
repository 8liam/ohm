import { AMP_DRIVER_KIND } from "@t3tools/contracts/acpRegistry";
import { defineProviderClient } from "@t3tools/provider-core/client";

import { AmpSettings } from "./settings.ts";

// Glyph from the ACP Registry entry for amp-acp.
export const ampClient = defineProviderClient({
  driverKind: AMP_DRIVER_KIND,
  label: "Amp",
  settingsSchema: AmpSettings,
  hasDefaultInstance: true,
  icon: {
    viewBox: "0 0 28 28",
    fill: { light: "#000000", dark: "#FFFFFF" },
    paths: [
      {
        d: "M13.9197 13.61L17.3816 26.566L14.242 27.4049L11.2645 16.2643L0.119926 13.2906L0.957817 10.15L13.9197 13.61Z",
      },
      { d: "M13.7391 16.0892L4.88169 24.9056L2.58872 22.6019L11.4461 13.7865L13.7391 16.0892Z" },
      {
        d: "M18.9386 8.58315L22.4005 21.5392L19.2609 22.3781L16.2833 11.2374L5.13879 8.26381L5.97668 5.12318L18.9386 8.58315Z",
      },
      {
        d: "M23.9803 3.55632L27.4422 16.5124L24.3025 17.3512L21.325 6.21062L10.1805 3.23698L11.0183 0.0963593L23.9803 3.55632Z",
      },
    ],
  },
});
