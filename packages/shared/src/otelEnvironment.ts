/** Enclave never exports relay traces. Callers keep this check until the relay code is removed. */
export const isRelayTracingEnabled = (
  _env: Readonly<Record<string, string | undefined>>,
): boolean => false;
