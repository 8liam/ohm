import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import {
  GITHUB_ENTERPRISE_MESSAGES as messages,
  GITHUB_SOURCE_CONTROL_KIND,
  readGitHubEnterpriseSettings,
  type GitHubEnterpriseFormValue,
} from "./gitHubEnterpriseSettings.config";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function GitHubEnterpriseSettings({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const m = useMessages();
  const gt = useGT();
  const saved = useEnvironmentSettings(environmentId, readGitHubEnterpriseSettings);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save GitHub Enterprise settings",
  });
  const canUpdateSettings = useAtomValue(
    serverEnvironment.updateSettings.permissionAtom(environmentId),
  );
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const host = draft ?? saved.githubEnterpriseHost;

  const save = async (patch: Partial<GitHubEnterpriseFormValue>) => {
    setSaving(true);
    await updateSettings({
      environmentId,
      input: { patch: { sourceControlHosts: { [GITHUB_SOURCE_CONTROL_KIND]: patch } } },
    });
    setSaving(false);
    setDraft(null);
  };
  const commitHost = () => {
    const next = host.trim();
    if (next === saved.githubEnterpriseHost) return setDraft(null);
    void save({ githubEnterpriseHost: next });
  };

  return (
    <SettingsSection
      title={m(messages.title)}
      titleAction={
        <Badge variant="info" size="sm">
          {m(messages.comingSoon)}
        </Badge>
      }
      description={m(messages.description)}
    >
      <SettingsRow
        title={m(messages.enableTitle)}
        description={m(messages.enableDescription)}
        control={
          <Switch
            checked={saved.enableGitHubEnterprise}
            disabled={saving || !canUpdateSettings}
            onCheckedChange={(checked) => void save({ enableGitHubEnterprise: Boolean(checked) })}
            aria-label={m(messages.enableTitle)}
          />
        }
      />
      <SettingsRow
        title={m(messages.hostTitle)}
        description={m(messages.hostDescription)}
        control={
          <Input
            className="w-full sm:w-56"
            value={host}
            placeholder={m(messages.hostPlaceholder)}
            disabled={!saved.enableGitHubEnterprise || saving || !canUpdateSettings}
            spellCheck={false}
            autoCapitalize="none"
            aria-label={gt`GitHub Enterprise host`}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitHost}
            onKeyDown={(event) => {
              if (event.key === "Enter") commitHost();
            }}
          />
        }
      />
    </SettingsSection>
  );
}
