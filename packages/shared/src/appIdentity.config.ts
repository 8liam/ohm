/**
 * Enclave's runtime identity. Every value differs from T3 Code's so both can run on one machine
 * without sharing a data dir, port, URL scheme, app id or MCP server name.
 */

/** Shifts every T3 Code default port (3773, dev 13773/5733) clear of its dev scan ranges. */
const PORT_SHIFT = 20_000;

export const APP_IDENTITY = {
  baseDirName: ".enclave",
  cliName: "enclave",
  appId: "dev.enclave.app",
  devAppId: "dev.enclave.app.dev",
  protocolScheme: "enclave",
  devProtocolScheme: "enclave-dev",
  userDataDirName: "Enclave",
  devUserDataDirName: "Enclave (Dev)",
  mcpServerName: "enclave",
  directMcpServerName: "enclave-direct",
} as const;

/** The command a user types. Runtime executables inside `runtime/versions` keep the `t3` name. */
export const CLI_LAUNCHER = {
  posix: APP_IDENTITY.cliName,
  windowsShim: `${APP_IDENTITY.cliName}.cmd`,
  windowsExe: `${APP_IDENTITY.cliName}.exe`,
} as const;

export const APP_ENV = {
  home: "ENCLAVE_HOME",
  port: "ENCLAVE_PORT",
  portOffset: "ENCLAVE_PORT_OFFSET",
  installBinDir: "ENCLAVE_INSTALL_BIN_DIR",
} as const;

export const APP_PORTS = {
  server: 3773 + PORT_SHIFT,
  devServer: 13773 + PORT_SHIFT,
  devWeb: 5733 + PORT_SHIFT,
} as const;
