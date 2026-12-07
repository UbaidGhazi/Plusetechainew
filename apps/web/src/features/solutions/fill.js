import { setupText } from '@pulse/shared'
import { AT_LIMIT } from '../landing/content.js'

/**
 * Fills {placeholders} in copy from the plans config, so numbers live in one place:
 * any allowance ({faqs}, {voiceMinutes}, ...), {setup} and {atLimit}.
 */
export function fill(text, plan) {
  const values = { ...plan.allowances, setup: setupText(plan), atLimit: AT_LIMIT[plan.code] }
  return text.replace(/\{(\w+)\}/g, (_, key) => {
    const value = values[key] ?? ''
    return typeof value === 'number' ? value.toLocaleString('en-CA') : value
  })
}
