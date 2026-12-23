import { SettingsSecretValue } from "@t3tools/contracts/settingsSecretValue";
import { secretSetting } from "@t3tools/contracts/settings";
import { TrimmedString } from "@t3tools/contracts/baseSchemas";
import { CustomModelSetting } from "@t3tools/contracts/model";
import { makeProviderSettingsSchema } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const AcpRegistryDistributionPreference = Schema.Literals(["auto", "binary", "npx", "uvx"]);
export type AcpRegistryDistributionPreference = typeof AcpRegistryDistributionPreference.Type;

export const AcpRegistrySettings = makeProviderSettingsSchema(
  {
    source: Schema.Literals(["registry", "local"]).pipe(
      Schema.withDecodingDefault(Effect.succeed("registry")),
      Schema.annotateKey({
        title: "ACP source",
        providerSettingsForm: {
          control: "select",
          options: [
            { value: "registry", label: "ACP Registry" },
            { value: "local", label: "Local command" },
          ],
        },
      }),
    ),
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    agentId: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Registry agent ID",
        description: "Agent identifier from Ohm's pinned agent list, for example 'amp-acp'.",
        providerSettingsForm: { placeholder: "amp-acp", clearWhenEmpty: "persist" },
      }),
    ),
    commandPath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Executable override",
        description:
          "Executable on this environment. For registry agents, this overrides the distribution executable while keeping its arguments and environment.",
        providerSettingsForm: { placeholder: "Registry default", clearWhenEmpty: "omit" },
      }),
    ),
    commandArgs: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    authMethodId: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Authentication method",
        description:
          "Optional ACP authentication method ID. By default, the first agent-managed method is selected.",
        providerSettingsForm: { placeholder: "auto", clearWhenEmpty: "omit" },
      }),
    ),
    distribution: AcpRegistryDistributionPreference.pipe(
      Schema.withDecodingDefault(Effect.succeed("auto")),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    customModels: Schema.Array(CustomModelSetting).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["source", "agentId", "commandPath", "authMethodId"],
  },
);
export type AcpRegistrySettings = typeof AcpRegistrySettings.Type;

const enabledSetting = Schema.Boolean.pipe(
  Schema.withDecodingDefault(Effect.succeed(true)),
  Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
);
const customModelsSetting = Schema.Array(CustomModelSetting).pipe(
  Schema.withDecodingDefault(Effect.succeed([])),
  Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
);

export const AmpSettings = makeProviderSettingsSchema(
  {
    enabled: enabledSetting,
    commandPath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "ACP bridge override",
        description:
          "Run this amp-acp executable instead of the pinned, checksum-verified download.",
        providerSettingsForm: { placeholder: "Pinned amp-acp", clearWhenEmpty: "omit" },
      }),
    ),
    ampServerUrl: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Amp server URL",
        description: "Your organization's Amp server. Passed to Amp as AMP_URL.",
        providerSettingsForm: { placeholder: "https://ampcode.com", clearWhenEmpty: "omit" },
      }),
    ),
    ampAccessToken: SettingsSecretValue.pipe(
      secretSetting,
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Amp access token",
        description: "Stored separately on the host. Passed to Amp as AMP_API_KEY.",
        providerSettingsForm: {
          control: "password",
          placeholder: "Use amp login",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    customModels: customModelsSetting,
  },
  { order: ["ampServerUrl", "ampAccessToken", "commandPath"] },
);
export type AmpSettings = typeof AmpSettings.Type;

export const CopilotSettings = makeProviderSettingsSchema(
  {
    enabled: enabledSetting,
    commandPath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Copilot executable",
        description: "Defaults to copilot on PATH, then the pinned @github/copilot package.",
        providerSettingsForm: { placeholder: "copilot", clearWhenEmpty: "omit" },
      }),
    ),
    copilotGitHubHost: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "GitHub Enterprise host",
        description:
          "Your GitHub Enterprise Server or data-residency host. Passed to Copilot as GH_HOST.",
        providerSettingsForm: { placeholder: "github.com", clearWhenEmpty: "omit" },
      }),
    ),
    customModels: customModelsSetting,
  },
  { order: ["copilotGitHubHost", "commandPath"] },
);
export type CopilotSettings = typeof CopilotSettings.Type;
