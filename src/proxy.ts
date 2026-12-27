import { NextResponse, type NextRequest } from 'next/server'
import { peekPayload, SESSION_COOKIE } from './lib/auth/token'

/**
 * The front door. An optimistic check only: a request with no session cookie,
 * or one whose cookie has expired, is sent to sign in before anything renders.
 * It does NOT verify the signature; the data layer does that on every read
 * (lib/auth/dal.ts), so a forged cookie gets past here and no further.
 */

const OPEN = ['/login', '/setup']
/** Called by machines, not a browser: each route checks its own bearer secret. */
const MACHINE_POST = ['/api/alerting/trial', '/api/security/software-list']
const MACHINE_GET = ['/api/checks/metrics']

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  if (OPEN.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next()
  if (MACHINE_POST.includes(pathname) && request.method === 'POST') return NextResponse.next()
  if (MACHINE_GET.includes(pathname) && request.method === 'GET') return NextResponse.next()

  const session = peekPayload(request.cookies.get(SESSION_COOKIE)?.value, Math.floor(Date.now() / 1000))
  if (session) return NextResponse.next()

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  }
  const to = new URL('/login', request.url)
  if (pathname !== '/') to.searchParams.set('next', pathname + search)
  return NextResponse.redirect(to)
}

export const config = {
  // Everything except Next's own assets and static files.
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|woff2?)$).*)'],
}
