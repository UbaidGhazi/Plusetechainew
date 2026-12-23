import { render, screen } from '@testing-library/react'
import QRCode from 'qrcode'
import { expect, it } from 'vitest'
import { MfaSecret } from './MfaSecret.jsx'

it('shows a QR code of the setup link, and the key to type instead', async () => {
  const uri = 'otpauth://totp/Deskavo:sam%40example.test?secret=JBSWY3DPEHPK3PXP&issuer=Deskavo&digits=6&period=30'
  render(<MfaSecret secret="JBSWY3DPEHPK3PXP" uri={uri} />)
  const img = await screen.findByRole('img', { name: /QR code/ })
  const svg = await QRCode.toString(uri, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' })
  expect(decodeURIComponent(img.getAttribute('src'))).toContain(svg)
  expect(screen.getByText('JBSW Y3DP EHPK 3PXP')).toBeInTheDocument()
})
