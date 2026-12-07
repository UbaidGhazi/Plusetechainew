import { UsageMeter } from '../../components/ui/UsageMeter.jsx'
import { DEMO_ALLOWANCE } from './demoData.js'

/** Minutes used of the sample allowance (100, alert at 80), labelled as sample data. */
export function DemoUsageMeter({ used, businessName, className }) {
  return (
    <UsageMeter
      label={`${DEMO_ALLOWANCE.label}${businessName ? ` · ${businessName}` : ''}`}
      used={used}
      limit={DEMO_ALLOWANCE.limit}
      unit={DEMO_ALLOWANCE.unit}
      className={className}
    />
  )
}
