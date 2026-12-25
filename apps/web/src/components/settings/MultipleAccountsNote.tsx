import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { T, Var } from "gt-react";
import { ExternalLinkIcon, InfoIcon } from "lucide-react";

import { providersIgnoringCheckedAtAtom } from "../../state/server";
import { Alert, AlertDescription } from "../ui/alert";
import { InlineButton } from "../ui/button";

const MULTIPLE_ACCOUNTS_FAQ_URL =
  "https://github.com/8liam/ohm/blob/main/docs/user/faq.md#can-i-add-a-bunch-of-accounts-for-one-agent";

const PROVIDER_NAMES = new Map<string, string>([
  ["codex", "Codex"],
  ["claudeAgent", "Claude"],
]);

/** Shown while adding a Claude or Codex account when the environment already has one signed in. */
export function MultipleAccountsNote({
  environmentId,
  driver,
}: {
  readonly environmentId: EnvironmentId;
  readonly driver: ProviderDriverKind;
}) {
  const providerName = PROVIDER_NAMES.get(driver);
  const hasSignedInAccount = useAtomValue(
    providersIgnoringCheckedAtAtom(environmentId),
    (providers) =>
      providerName !== undefined &&
      providers.some(
        (provider) => provider.driver === driver && provider.auth.status === "authenticated",
      ),
  );
  if (!hasSignedInAccount) return null;
  return (
    <Alert variant="info" role="note">
      <InfoIcon aria-hidden />
      <AlertDescription>
        <p>
          <T>
            We do not recommend managing multiple <Var>{providerName}</Var> accounts in Ohm.{" "}
            <InlineButton
              render={<a href={MULTIPLE_ACCOUNTS_FAQ_URL} target="_blank" rel="noreferrer" />}
            >
              More info
              <ExternalLinkIcon aria-hidden className="size-3" />
            </InlineButton>
          </T>
        </p>
      </AlertDescription>
    </Alert>
  );
}
