// Joins class names, skipping falsy values. Class names must still be written in full.
export const cx = (...parts) => parts.filter(Boolean).join(' ')
