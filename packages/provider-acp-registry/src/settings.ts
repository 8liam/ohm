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
        title: "Agent source",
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
        title: "Agent ID",
        description: "From Ohm's pinned agent list, such as amp-acp.",
        providerSettingsForm: { placeholder: "amp-acp", clearWhenEmpty: "persist" },
      }),
    ),
    commandPath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Command",
        description: "Runs instead of the registry's program.",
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
        title: "Sign-in method",
        description: "ID of a sign-in method the agent offers.",
        providerSettingsForm: { signIn: true, placeholder: "Automatic", clearWhenEmpty: "omit" },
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
