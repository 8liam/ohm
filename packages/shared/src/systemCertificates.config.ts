/** Node's switch for trusting the OS certificate store; child processes read it at startup. */
export const SYSTEM_CA_ENV = "NODE_USE_SYSTEM_CA";
export const SYSTEM_CA_ENABLED = "1";
/** Set by the user to keep Node's bundled roots only. */
export const SYSTEM_CA_DISABLED = "0";
