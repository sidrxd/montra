import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { Empty } from '@/components/dashboard/empty'
import type { Account } from '@/lib/auth/users'

/** Admins, then operators, then viewers; each by name. */
export function sortAccounts(list: Account[]): Account[] {
  const rank = { admin: 0, operator: 1, viewer: 2 } as const
  return [...list].sort((a, b) => rank[a.role] - rank[b.role] || a.username.localeCompare(b.username))
}

export function addedBy(a: Account) {
  return a.createdBy === 'setup' ? 'first-run setup' : a.createdBy
}

/** One role's accounts as a cabinet of faceplates, each opening that account. */
export function RoleCabinet({ title, accounts, me, emptyText }: { title: string; accounts: Account[]; me: string; emptyText: string }) {
  const id = `role-${title.toLowerCase()}`
  return (
    <section aria-labelledby={id} className="cabinet rounded-[4px] p-[5px]">
      <div className="flex items-baseline gap-2 px-2 pb-2.5 pt-1.5">
        <h2 id={id} className="font-plate text-[17px] font-semibold tracking-[0.01em] text-text">{title}</h2>
        <span className="font-plate tnum text-[15px] text-text-faint">{accounts.length}</span>
      </div>
      {accounts.length === 0 ? (
        <div className="overflow-hidden rounded-[2px] bg-rail">
          <span className="hatch block h-2 w-full" aria-hidden />
          <p className="px-4 py-3 text-[13.5px] text-text-dim">{emptyText}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-px overflow-hidden rounded-[2px] bg-rail">
          {accounts.map((a) => (
            <li key={a.username}>
              <Link href={`/settings/accounts/${encodeURIComponent(a.username)}`} className="row-hover face flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-face-hi">
                <span className="font-plate min-w-0 truncate text-[16px] text-text">{a.username}</span>
                {a.username === me && <span className="tape">You</span>}
                <span className="tnum ml-auto hidden text-[13px] text-text-faint sm:inline">Added {a.createdAt.slice(0, 10)} by {addedBy(a)}</span>
                <ChevronRight className="size-4 shrink-0 text-text-faint sm:ml-0 ml-auto" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function AdminOnly() {
  return (
    <Empty
      title="Only an admin can manage accounts"
      body="Ask an admin to add or remove people. You can change your own password under Your account."
      action={<Link href="/settings/profile" className="switch mt-2 border-cabinet-edge bg-cabinet text-text">Your account</Link>}
    />
  )
}
