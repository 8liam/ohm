/**
 * The vendors' own install scripts for the CLIs T3 Code can set up on first run. The server runs
 * these and the clients show them, so both read this one table. None needs Node or sudo.
 */
const VENDOR_CLI_INSTALL_COMMANDS = {
  amp: {
    binary: "amp",
    signIn: "amp login",
    posix: "curl -fsSL https://ampcode.com/install.sh | bash",
    windows: "irm https://ampcode.com/install.ps1 | iex",
  },
  githubCopilot: {
    binary: "copilot",
    // Copilot has no sign-in subcommand: its CLI starts, then the user runs /login.
    signIn: "copilot",
    posix: "curl -fsSL https://gh.io/copilot-install | bash",
    windows: "winget install --id GitHub.Copilot --exact --silent",
  },
} as const;

export type VendorCliInstallDriver = keyof typeof VENDOR_CLI_INSTALL_COMMANDS;

export function isVendorCliInstallDriver(driver: string): driver is VendorCliInstallDriver {
  return Object.hasOwn(VENDOR_CLI_INSTALL_COMMANDS, driver);
}

/** What a terminal types to sign in to an installed CLI. */
export function vendorCliSignInCommand(driver: VendorCliInstallDriver): string {
  return VENDOR_CLI_INSTALL_COMMANDS[driver].signIn;
}

export function vendorCliInstallCommand(
  driver: VendorCliInstallDriver,
  platform: "darwin" | "linux" | "windows" | "unknown",
): string {
  const commands = VENDOR_CLI_INSTALL_COMMANDS[driver];
  return platform === "windows" ? commands.windows : commands.posix;
}

export function vendorCliBinary(driver: VendorCliInstallDriver): string {
  return VENDOR_CLI_INSTALL_COMMANDS[driver].binary;
}

/**
 * Where each script puts its CLI, given the env the script runs with. None of them changes the
 * PATH of a process that is already running, so the server appends these to the PATH it gives
 * providers.
 */
function vendorCliInstallDirectory(
  driver: VendorCliInstallDriver,
  input: {
    readonly platform: NodeJS.Platform;
    readonly home: string;
    readonly env: NodeJS.ProcessEnv;
  },
): string {
  const windows = input.platform === "win32";
  const read = (name: string) =>
    (windows
      ? Object.entries(input.env).findLast(([key]) => key.toUpperCase() === name)?.[1]
      : input.env[name]
    )?.trim() || undefined;
  const home = read(windows ? "USERPROFILE" : "HOME") ?? input.home;
  switch (driver) {
    case "amp": {
      const ampHome = read("AMP_HOME") ?? (windows ? `${home}\\.amp` : `${home}/.amp`);
      return windows ? `${ampHome}\\bin` : `${ampHome}/bin`;
    }
    case "githubCopilot": {
      if (!windows) return `${read("PREFIX") ?? `${home}/.local`}/bin`;
      const localAppData = read("LOCALAPPDATA") ?? `${home}\\AppData\\Local`;
      return `${localAppData}\\Microsoft\\WinGet\\Links`;
    }
  }
}

export function vendorCliInstallDirectories(input: {
  readonly platform: NodeJS.Platform;
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
}): ReadonlyArray<string> {
  const drivers = Object.keys(VENDOR_CLI_INSTALL_COMMANDS).filter(isVendorCliInstallDriver);
  return [...new Set(drivers.map((driver) => vendorCliInstallDirectory(driver, input)))];
}
