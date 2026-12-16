import { THEME_SCRIPT } from '@/lib/theme-script'
import type { Metadata } from 'next'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import './globals.css'

// One family in two widths. Barlow comes from road and equipment signage, the
// lettering a rack actually wears; the condensed cut fits a long hostname
// on a 1U faceplate without shrinking it below reading size.
const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-barlow',
  display: 'swap',
})
const plate = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-barlow-plate',
  display: 'swap',
})

export const metadata: Metadata = {
  title: { default: 'MONTRA', template: '%s – MONTRA' },
  description: 'Every host on one floor, one cabinet per cloud, with what is wrong lit up.',
}

/*
  Direction (Rack elevation, 3rd of 7, seed 85d4ba87). Kept here for whoever
  edits this next; it is not sent to the browser.

  THESIS: The estate is a data-centre floor: one cabinet per cloud, one faceplate
    per host. Refuses the stat-card row over a table.
  OWN-WORLD: Dark concrete raised floor with tile seams; powder-black cabinets
    with cage-nut rails; graphite faceplates with silkscreen in Barlow Condensed;
    LEDs green (quiet), amber, red, locate blue; hatching means not measured.
  STORY: The operator sees every host at once, reads the legend as the totals,
    spots lit faults, focuses a unit for its readout, then leaves for tsh.
  FIRST VIEWPORT: Sidebar left. Pinned header with the headline (host and cloud
    count), search, filters and product switches; legend beneath. Floor of
    cabinets: Firing first, then clouds by size, small clouds sharing one cabinet.
*/

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script sets data-theme on <html> before React hydrates, so
    // the server's attributes are expected to differ there and only there.
    <html lang="en" className={`dark ${barlow.variable} ${plate.variable}`} data-theme="night" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        {children}
      </body>
    </html>
  )
}
