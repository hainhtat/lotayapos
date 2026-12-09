export function createIdempotencyKey(prefix = "") {
  const cryptoApi = globalThis.crypto;
  let value: string;
  if (typeof cryptoApi?.randomUUID === "function") value = cryptoApi.randomUUID();
  else if (typeof cryptoApi?.getRandomValues === "function") {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    value = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  } else value = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return prefix ? `${prefix}${value}` : value;
}
