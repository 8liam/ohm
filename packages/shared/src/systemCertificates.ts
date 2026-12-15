import * as NodeTls from "node:tls";

import {
  SYSTEM_CA_DISABLED,
  SYSTEM_CA_ENABLED,
  SYSTEM_CA_ENV,
} from "./systemCertificates.config.ts";

/**
 * Managed company devices inspect TLS with roots that only the OS store holds, and Node trusts
 * its bundled roots alone. Adds the OS roots to this process and, through the environment, to
 * every child it starts. Call before anything opens a connection.
 */
export function useSystemCertificates(env: NodeJS.ProcessEnv = process.env): void {
  if (env[SYSTEM_CA_ENV] === SYSTEM_CA_DISABLED) return;
  env[SYSTEM_CA_ENV] = SYSTEM_CA_ENABLED;
  const roots = new Set([
    ...NodeTls.getCACertificates("default"),
    ...NodeTls.getCACertificates("system"),
  ]);
  NodeTls.setDefaultCACertificates([...roots]);
}
