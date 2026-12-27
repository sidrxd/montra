/**
 * Every Settings page, in the one order used everywhere: the hub, the side
 * menu and the breadcrumbs all read from here, so they cannot drift apart.
 *
 * Sorted by what a new install needs first. Connections come in the order the
 * dashboard depends on them: Teleport (the list of servers), then Grafana
 * (what is wrong with them), then Uptime Kuma (the outside check). Access comes
 * after, because nobody else can be added until something is worth showing.
 */

export type SettingsKey = 'teleport' | 'grafana' | 'uptime-kuma' | 'digitalocean' | 'accounts' | 'profile'

export interface SettingsItem {
  key: SettingsKey
  title: string
  href: string
  blurb: string
  adminOnly?: boolean
}

export interface SettingsGroup {
  key: 'connections' | 'access'
  title: string
  /** A group with its own page can be a breadcrumb. */
  href?: string
  blurb: string
  items: SettingsItem[]
}

export const SETTINGS_ROOT = { href: '/settings', label: 'Settings' }

export const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    key: 'connections',
    title: 'Connections',
    href: '/settings/connections',
    blurb: 'Where MONTRA reads from. Each one is optional; a missing one shows as not connected, never as healthy.',
    items: [
      { key: 'teleport', title: 'Teleport', href: '/settings/connections/teleport', blurb: 'The inventory: every server enrolled in Teleport.' },
      { key: 'grafana', title: 'Grafana', href: '/settings/connections/grafana', blurb: 'Alert rules, and every metric through its datasource proxy.' },
      { key: 'uptime-kuma', title: 'Uptime Kuma', href: '/settings/connections/uptime-kuma', blurb: 'The outside watcher, read directly so it survives a pipeline outage.' },
      { key: 'digitalocean', title: 'DigitalOcean', href: '/settings/connections/digitalocean', blurb: 'Droplets and their firewalls, read only, for the Security pages.' },
    ],
  },
  {
    key: 'access',
    title: 'Access',
    blurb: 'Who can sign in, and what they can change.',
    items: [
      { key: 'accounts', title: 'Accounts', href: '/settings/accounts', blurb: 'Add and remove people, as admins or viewers. Only admins get the terminal.', adminOnly: true },
      { key: 'profile', title: 'Your account', href: '/settings/profile', blurb: 'Your password, and signing out.' },
    ],
  },
]

export const CONNECTIONS_CRUMB = { href: '/settings/connections', label: 'Connections' }
export const ACCOUNTS_CRUMB = { href: '/settings/accounts', label: 'Accounts' }

/** The groups and items this person may see. */
export function visibleGroups(isAdmin: boolean): SettingsGroup[] {
  return SETTINGS_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => isAdmin || !i.adminOnly) }))
    .filter((g) => g.items.length > 0)
}
