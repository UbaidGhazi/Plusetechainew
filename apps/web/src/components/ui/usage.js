export const WARN_AT = 0.8

/** 'ok' below 80%, 'warn' from 80%, 'cap' at or over the limit. */
export function usageLevel(used, limit) {
  if (limit > 0 && used >= limit) return 'cap'
  if (limit > 0 && used / limit >= WARN_AT) return 'warn'
  return 'ok'
}
