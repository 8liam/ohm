import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import {
  applyProviderDraft,
  EMPTY_PROVIDER_DRAFT,
  hasProviderDraft,
  withProviderDraftText,
} from "./providerInstanceDraft.ts";
import { describeProviderInstance } from "./providerInstanceSettings.ts";

describe("provider instance draft", () => {
  const driver = ProviderDriverKind.make("amp");
  const describeSaved = (saved: object) =>
    describeProviderInstance({
      config: {
        environment: { label: "Mac", capabilities: {} },
        settings: { providerInstances: {}, projectSettingsOverrides: {} },
      } as unknown as ServerConfig,
      providers: [],
      row: {
        instanceId: ProviderInstanceId.make("amp"),
        driver,
        isDefault: true,
        explicitInstance: { driver, ...saved },
      },
      projectIds: null,
    });

  it("saves only the typed text, on top of what was saved meanwhile", () => {
    const { instance } = describeSaved({ config: { commandPath: "amp-acp" } });
    const draft = withProviderDraftText(
      EMPTY_PROVIDER_DRAFT,
      instance,
      "config.commandPath",
      "/opt/amp-acp",
    );

    expect(
      applyProviderDraft(
        draft,
        describeSaved({
          enabled: false,
          config: { commandPath: "amp-acp", ampServerUrl: "https://amp.example.com" },
        }),
      ),
    ).toEqual({
      driver,
      enabled: false,
      config: { commandPath: "/opt/amp-acp", ampServerUrl: "https://amp.example.com" },
    });
    expect(
      hasProviderDraft(withProviderDraftText(draft, instance, "config.commandPath", "amp-acp")),
    ).toBe(false);
  });
});
