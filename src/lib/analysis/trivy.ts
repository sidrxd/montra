import 'server-only'
import { remote, dockerUsable, haveBinary, type DockerAccess, type Operator } from './exec'
import type { Blocker, Evidence } from './types'

/**
 * The security analysis: Trivy against what is actually running on a host.
 *
 * WHAT IT SCANS, and why that and not the whole disk. Trivy can scan a root
 * filesystem, but on these hosts that means tens of thousands of distro
 * packages whose CVEs are mostly unreachable and never actioned — the kind of
 * report that gets filed and ignored. The container images a host is actually
 * running are the part where a finding is both real and fixable by a rebuild,
 * so that is what this scans.
 *
 * HOW IT RUNS. Native `trivy` first. Until someone installs it on a host,
 * every run there ends at the blocker below rather than at a scan.
 *
 * WHY --image-src docker, which is the important flag in this file.
 * Trivy's default image lookup is: local Docker Engine, then containerd, then
 * Podman, then THE CONTAINER REGISTRY (documented at
 * trivy.dev/docs/latest/target/container_image/). The daemon is "skipped if
 * Docker Engine is not running locally" — and, in practice, also when the login
 * cannot reach its socket. Without this flag, `trivy image myapp:latest` on that
 * host does not fail. It quietly pulls myapp:latest from the public registry
 * and scans that instead, producing a clean, plausible, completely unrelated
 * report about an artifact the host has never run. Pinning the source to the
 * daemon turns that into a loud "image not found", which is the only acceptable
 * outcome: this page exists because the estate keeps producing checks that
 * cannot tell their own failure from the condition they test.
 *
 * WHY --scanners vuln, beyond speed. `trivy image` enables vulnerability AND
 * secret scanning by default. Secret findings quote the secret. Those would
 * land in the stored run JSON and in the text posted to the model, so secret
 * scanning stays off here and belongs in a tool whose output is handled
 * accordingly.
 *
 * KNOWN LIMIT. Scanning is by the image reference the container was started
 * with. If that tag has since been re-pulled locally, Trivy scans the newer
 * image under that tag rather than the older one the container still runs. The
 * image ID the container is actually on is recorded beside every result so the
 * discrepancy is visible, but it is not currently detected. Unverified against
 * a live Trivy, because none is installed to verify against.
 *
 * THE SOCKET MOUNT, stated plainly rather than buried. Scanning local images
 * from inside a container requires handing that container the Docker socket,
 * which is equivalent to root on the host. That is also why the image below is
 * pinned to a version rather than floating on :latest — a mutable tag that is
 * handed the socket is a mutable tag that is handed root. `aquasec/trivy` is
 * reputable, but this is a real privilege grant and should be a deliberate
 * choice, not a side effect of clicking Analyse. Installing the native binary
 * avoids the question entirely, and is the recommendation.
 */

const IMAGE_REF = /^[A-Za-z0-9][A-Za-z0-9._\/:@-]{0,254}$/
const IMAGE_ID = /^(sha256:)?[a-f0-9]{12,71}$/

/** Pinned deliberately: this image is handed the Docker socket. Bump knowingly. */
const TRIVY_IMAGE = 'aquasec/trivy:0.77.0'
/** Without a persistent cache every scan re-downloads the vulnerability database. */
const TRIVY_CACHE = '/var/tmp/trivy-cache'

export interface TrivyFinding {
  id: string
  pkg: string
  installed: string
  fixedIn: string
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN'
  title: string
}

/** A container image a host is currently running: what it is called, and what it is. */
export interface RunningImage {
  /** The reference the container was started with, e.g. `grafana/grafana:11.3.0`. */
  ref: string
  /** The resolved image ID the container is actually running, when Docker reported one. */
  id: string
}

export interface ImageReport {
  image: string
  imageId: string
  findings: TrivyFinding[]
  problem?: string
}

/** How Trivy can be invoked on this host, or why it cannot be. */
export type TrivyPath =
  | { how: 'native'; prefix: DockerAccess['prefix'] }
  | { how: 'container'; prefix: DockerAccess['prefix'] }
  | { how: 'blocked'; blocker: Blocker }

export async function trivyPath(op: Operator, host: string, login: string, allowContainer: boolean): Promise<TrivyPath> {
  const trivy = await haveBinary(op, host, login, 'trivy')
  // The check itself could not run. Report that, and never as "Trivy is not
  // installed": the two have different causes and completely different
  // remedies, and only one of them is a fact about the host.
  if (!trivy.present && !trivy.known) {
    return {
      how: 'blocked',
      blocker: {
        reason: `MONTRA could not run commands on ${host}, so whether Trivy is installed there is unknown. This is not a finding about the host.`,
        remedy:
          `The check reported:\n  ${trivy.problem}\n\n` +
          'An analysis runs as your own Teleport sign-in, never as MONTRA, so this is usually one of\n' +
          'two things: that sign-in has expired — open the Terminal and run tsh login --user=<you> — or your\n' +
          `Teleport roles do not allow ${login} on this host.`,
        remedyKind: 'note',
        where: `${login}@${host}`,
      },
    }
  }

  const docker = await dockerUsable(op, host, login)
  // Native Trivy reads local images through the Docker daemon too, so it needs the same access.
  if (trivy.present) return { how: 'native', prefix: docker.prefix }
  if (docker.usable && allowContainer) return { how: 'container', prefix: docker.prefix }

  return {
    how: 'blocked',
    blocker: {
      reason: docker.usable
        ? 'Trivy is not installed on this host, and the containerised scanner is switched off.'
        : 'Trivy is not installed on this host, and this login cannot use Docker there, so the containerised scanner cannot run either.',
      remedy:
        'Install the native binary, so the Docker socket is never handed to a container. These are the official\n' +
        'Debian/Ubuntu lines from trivy.dev, with the key written by sudo rather than\n' +
        'through a redirect sudo never sees:\n' +
        '  sudo apt-get install -y wget gnupg\n' +
        '  wget -qO - https://aquasecurity.github.io/trivy-repo/deb/public.key | sudo gpg --dearmor -o /usr/share/keyrings/trivy.gpg\n' +
        '  echo "deb [signed-by=/usr/share/keyrings/trivy.gpg] https://aquasecurity.github.io/trivy-repo/deb generic main" | sudo tee /etc/apt/sources.list.d/trivy.list\n' +
        '  sudo apt-get update && sudo apt-get install -y trivy\n' +
        'The suite is literally "generic", not the release codename. Trivy also needs\n' +
        'outbound HTTPS to ghcr.io for its vulnerability database, which it fetches on\n' +
        'first scan.\n' +
        'The alternative is the containerised scanner, which mounts the Docker socket and\n' +
        'is therefore equivalent to granting root. Prefer the binary.',
      where: `${login}@${host}`,
    },
  }
}

/**
 * The images a host is currently running.
 *
 * Both the reference and the resolved image ID are taken, from one `docker ps`,
 * so a report can say which image ID it was actually looking at rather than
 * only the tag that pointed there.
 */
export async function runningImages(op: Operator, host: string, login: string, prefix: DockerAccess['prefix']): Promise<{ images: RunningImage[]; problem?: string }> {
  // Two fields, from `docker inspect` on each running container: .Config.Image
  // is the reference it was started with, .Image is the resolved image ID.
  // Do not "simplify" this to `docker ps --format '{{.Image}} {{.ImageID}}'` —
  // .ImageID is not a field of docker ps's container context, and that form
  // fails the template outright, printing nothing to stdout. It therefore reads
  // as a host with no containers rather than as an error. Verified against
  // Docker 29.10.0.
  const r = await remote(
    op,
    host,
    login,
    `${prefix}docker ps -q 2>/dev/null | xargs -r ${prefix}docker inspect -f '{{.Config.Image}} {{.Image}}' 2>/dev/null | sort -u`,
    'image list',
  )
  if (!r.stdout.trim()) {
    return { images: [], problem: r.problem || 'No running containers, or the Docker socket could not be read.' }
  }

  const seen = new Set<string>()
  const images: RunningImage[] = []
  for (const line of r.stdout.split('\n')) {
    const [ref, id = ''] = line.trim().split(/\s+/)
    if (!ref || !IMAGE_REF.test(ref) || seen.has(ref)) continue
    seen.add(ref)
    images.push({ ref, id: IMAGE_ID.test(id) ? id : '' })
  }
  return { images }
}

function parseTrivy(json: string): { findings: TrivyFinding[]; problem?: string } {
  let doc: unknown
  try {
    doc = JSON.parse(json)
  } catch {
    return { findings: [], problem: 'Trivy did not return JSON. Its output is kept as evidence instead.' }
  }
  const results = (doc as { Results?: unknown[] }).Results
  if (!Array.isArray(results)) return { findings: [] }
  const findings: TrivyFinding[] = []
  for (const res of results) {
    const vulns = (res as { Vulnerabilities?: unknown[] }).Vulnerabilities
    if (!Array.isArray(vulns)) continue
    for (const v of vulns) {
      const o = v as Record<string, string>
      // Trivy guarantees VulnerabilityID, PkgName, InstalledVersion and
      // Severity are populated; everything else may legitimately be absent.
      findings.push({
        id: o.VulnerabilityID ?? '?',
        pkg: o.PkgName ?? '?',
        installed: o.InstalledVersion ?? '',
        fixedIn: o.FixedVersion ?? '',
        severity: (o.Severity as TrivyFinding['severity']) ?? 'UNKNOWN',
        title: (o.Title ?? o.Description ?? '').slice(0, 220),
      })
    }
  }
  return { findings }
}

const RANK: Record<TrivyFinding['severity'], number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, UNKNOWN: 4 }

/** Scan one image. Severities are limited at the scanner, not after, so the transfer stays small. */
export async function scanImage(
  op: Operator,
  host: string,
  login: string,
  image: RunningImage,
  how: 'native' | 'container',
  prefix: DockerAccess['prefix'],
): Promise<ImageReport> {
  const base = { image: image.ref, imageId: image.id }
  if (!IMAGE_REF.test(image.ref)) return { ...base, findings: [], problem: 'That image reference was refused.' }

  // --image-src docker: never silently fall through to the public registry.
  const args =
    `--quiet --format json --image-src docker --severity CRITICAL,HIGH ` +
    `--ignore-unfixed --scanners vuln --timeout 10m ${image.ref}`
  const command =
    how === 'native'
      ? `${prefix}trivy image ${args}`
      : // --rm so nothing accumulates; the socket mount is what makes a local
        // image visible; the cache mount stops every image re-downloading the
        // vulnerability database.
        `${prefix}docker run --rm -v /var/run/docker.sock:/var/run/docker.sock ` +
        `-v ${TRIVY_CACHE}:/root/.cache ${TRIVY_IMAGE} image ${args}`

  // 12 minutes: a first scan downloads the vulnerability database.
  const r = await remote(op, host, login, command, `trivy ${image.ref}`, 12 * 60_000)
  if (!r.stdout.trim()) return { ...base, findings: [], problem: r.problem || 'Trivy produced no output.' }

  const parsed = parseTrivy(r.stdout)
  parsed.findings.sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.pkg.localeCompare(b.pkg))
  return { ...base, findings: parsed.findings, problem: parsed.problem }
}

/** Fold the reports into the evidence a reasoner and a human both read. */
export function summarise(reports: ImageReport[]): Evidence {
  const all = reports.flatMap((r) => r.findings)
  const crit = all.filter((f) => f.severity === 'CRITICAL').length
  const high = all.filter((f) => f.severity === 'HIGH').length
  const fixable = all.filter((f) => f.fixedIn).length
  const failed = reports.filter((r) => r.problem).length

  const lines: string[] = []
  for (const r of reports) {
    // The image ID is carried into the text so a reader can tell which artifact
    // a finding is about, not merely which tag pointed at it at scan time.
    const head = `## ${r.image}${r.imageId ? `\n  running image ID: ${r.imageId}` : ''}`
    if (r.problem) {
      lines.push(`${head}\n  could not be scanned: ${r.problem}`)
      continue
    }
    if (r.findings.length === 0) {
      lines.push(`${head}\n  no fixable CRITICAL or HIGH findings`)
      continue
    }
    lines.push(
      `${head}\n` +
        r.findings
          .slice(0, 40)
          .map((f) => `  ${f.severity} ${f.id} ${f.pkg} ${f.installed} -> ${f.fixedIn || 'no fix'}  ${f.title}`)
          .join('\n') +
        (r.findings.length > 40 ? `\n  ... and ${r.findings.length - 40} more` : ''),
    )
  }

  return {
    id: 'trivy',
    label: 'Vulnerability scan',
    source: 'trivy',
    ok: failed < reports.length,
    detail:
      reports.length === 0
        ? 'No images to scan.'
        : `${reports.length} image${reports.length === 1 ? '' : 's'} scanned: ${crit} critical, ${high} high, ${fixable} with a fix available` +
          (failed ? `; ${failed} could not be scanned` : ''),
    text: lines.join('\n\n') || '(nothing scanned)',
    ms: 0,
  }
}
