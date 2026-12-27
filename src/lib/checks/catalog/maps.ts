import 'server-only'
import { randomUUID } from 'node:crypto'
import { COMMON_FIELDS, httpCheck, keyBad, billingBad, quotaBad, unexpected, type Template } from '../template'

const DELHI = { lat: '28.6139', lon: '77.2090' }

export const MAPS: Template[] = [
  {
    id: 'google-geocode', name: 'Google Maps (Geocoding)', provider: 'Google Maps Platform', category: 'maps',
    what: 'Geocodes "New Delhi". Google reports a bad key or billing in the body status, not the HTTP code, so that is what is tested.',
    docs: 'https://developers.google.com/maps/documentation/geocoding/requests-geocoding', verified: 'docs', tier: 'metered',
    unitCost: 'One Geocoding request; inside the 10,000 free per month.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true, pattern: { re: /^AIza[\w-]{35}$/, says: 'Google API keys start with AIza.' } }, ...COMMON_FIELDS],
    leastPrivilege: 'A key restricted to the Geocoding API, and by IP to montra-host if you can.',
    async run(ctx) {
      return httpCheck(ctx, { url: `https://maps.googleapis.com/maps/api/geocode/json?address=New+Delhi&key=${encodeURIComponent(ctx.v('apiKey'))}` }, {
        what: 'Google Maps', ok: 'Google geocoded the address.',
        test: (r) => {
          const j = r.json as { status?: string; error_message?: string } | null
          const msg = j?.error_message ? `: ${j.error_message}` : ''
          switch (j?.status) {
            case 'OK': return null
            case 'REQUEST_DENIED': return keyBad(`Google denied the request${msg}`)
            case 'OVER_DAILY_LIMIT': return billingBad(`Google: over the daily limit (invalid key, billing off, cap reached or card expired)${msg}`)
            case 'OVER_QUERY_LIMIT': return quotaBad(`Google: over the query limit${msg}`)
            default: return unexpected(`Google answered status ${j?.status ?? 'none'}${msg}.`)
          }
        },
      })
    },
  },
  {
    id: 'here-routing', name: 'HERE Routing', provider: 'HERE', category: 'maps',
    what: 'One car route across Delhi (Routing v8, summary only).',
    docs: 'https://www.here.com/docs/bundle/routing-api-developer-guide-v8/page/README.html', verified: 'docs', tier: 'metered',
    unitCost: 'One routing transaction.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: `https://router.hereapi.com/v8/routes?transportMode=car&origin=28.6139,77.2090&destination=28.5355,77.3910&return=summary&apiKey=${encodeURIComponent(ctx.v('apiKey'))}` }, {
        what: 'HERE', ok: 'HERE returned a route.',
        test: (r) => ((r.json as { routes?: unknown[] } | null)?.routes?.length ? null : unexpected('HERE answered without a route.')),
      })
    },
  },
  {
    id: 'ola-maps', name: 'Ola Maps (reverse geocode)', provider: 'Ola Maps', category: 'maps',
    what: 'Reverse-geocodes a point in Delhi (GET /places/v1/reverse-geocode).',
    docs: 'https://maps.olakrutrim.com/docs/geocoding/reverse-geocoding-api', verified: 'docs', tier: 'metered',
    unitCost: 'One reverse-geocode call.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    caveat: "Ola does not document its error answers or the full response; this passes on HTTP 200 with a result list. Confirm once with a wrong key.",
    async run(ctx) {
      return httpCheck(ctx, { url: `https://api.olamaps.io/places/v1/reverse-geocode?latlng=${DELHI.lat},${DELHI.lon}&api_key=${encodeURIComponent(ctx.v('apiKey'))}`, headers: { 'X-Request-Id': randomUUID() } }, {
        what: 'Ola Maps', ok: 'Ola Maps answered.',
        test: (r) => (Array.isArray((r.json as { results?: unknown[] } | null)?.results) ? null : unexpected('Ola Maps answered without results.')),
      })
    },
  },
  {
    id: 'geoapify', name: 'Geoapify (reverse geocode)', provider: 'Geoapify', category: 'maps',
    what: 'Reverse-geocodes a point in Delhi.',
    docs: 'https://apidocs.geoapify.com/docs/geocoding/reverse-geocoding/', verified: 'docs', tier: 'metered',
    unitCost: 'One credit (the free plan has 3,000 a day).',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: `https://api.geoapify.com/v1/geocode/reverse?lat=${DELHI.lat}&lon=${DELHI.lon}&apiKey=${encodeURIComponent(ctx.v('apiKey'))}` }, {
        what: 'Geoapify', ok: 'Geoapify answered.',
        test: (r) => ((r.json as { features?: unknown[] } | null)?.features?.length ? null : unexpected('Geoapify answered without features.')),
      })
    },
  },
  {
    id: 'ors-selfhosted', name: 'OpenRouteService (your own)', provider: 'OpenRouteService', category: 'maps',
    what: 'The health endpoint of a self-hosted ORS (GET /ors/v2/health); passes when it says ready.',
    docs: 'https://giscience.github.io/openrouteservice/api-reference/endpoints/health/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'every', minutes: 15 },
    fields: [{ key: 'base', label: 'ORS address', required: true, placeholder: 'http://10.0.0.5:8080' }, ...COMMON_FIELDS],
    caveat: 'The public api.openrouteservice.org has no health endpoint; check it with a generic HTTP check.',
    async run(ctx) {
      return httpCheck(ctx, { url: `${ctx.v('base').replace(/\/$/, '')}/ors/v2/health` }, {
        what: 'OpenRouteService', ok: 'ORS says it is ready.',
        test: (r) => ((r.json as { status?: string } | null)?.status === 'ready' ? null : unexpected(`ORS is not ready (${(r.json as { status?: string } | null)?.status ?? 'no status'}).`)),
      })
    },
  },
  {
    id: 'osrm', name: 'OSRM (your own)', provider: 'OSRM', category: 'maps',
    what: 'Snaps a point in Delhi to the road network (GET /nearest/v1/driving); passes on code Ok.',
    docs: 'https://project-osrm.org/docs/v5.24.0/api/#nearest-service', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'every', minutes: 15 },
    fields: [{ key: 'base', label: 'OSRM address', required: true, placeholder: 'http://10.0.0.6:5000' }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: `${ctx.v('base').replace(/\/$/, '')}/nearest/v1/driving/${DELHI.lon},${DELHI.lat}` }, {
        what: 'OSRM', ok: 'OSRM answered Ok.',
        test: (r) => ((r.json as { code?: string } | null)?.code === 'Ok' ? null : unexpected(`OSRM answered code ${(r.json as { code?: string } | null)?.code ?? 'none'}.`)),
      })
    },
  },
  {
    id: 'nominatim-selfhosted', name: 'Nominatim (your own)', provider: 'Nominatim', category: 'maps',
    what: 'The status endpoint of a self-hosted Nominatim (GET /status?format=json); passes on status 0.',
    docs: 'https://nominatim.org/release-docs/latest/api/Status/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'every', minutes: 15 },
    fields: [{ key: 'base', label: 'Nominatim address', required: true, placeholder: 'http://10.0.0.7:8080' }, ...COMMON_FIELDS],
    caveat: "Do not point this at nominatim.openstreetmap.org: its policy discourages periodic requests. It answers HTTP 200 even when unhealthy, so the body status is what counts.",
    async run(ctx) {
      return httpCheck(ctx, { url: `${ctx.v('base').replace(/\/$/, '')}/status?format=json` }, {
        what: 'Nominatim', ok: 'Nominatim reports status 0 (OK).',
        test: (r) => {
          const j = r.json as { status?: number; message?: string } | null
          return j?.status === 0 ? null : unexpected(`Nominatim reports status ${j?.status ?? 'none'}${j?.message ? `: ${j.message}` : ''}.`)
        },
      })
    },
  },
  {
    id: 'open-meteo', name: 'Open-Meteo (commercial API)', provider: 'Open-Meteo', category: 'maps',
    what: 'Current temperature for Delhi from the paid customer API.',
    docs: 'https://open-meteo.com/en/docs', verified: 'docs', tier: 'metered',
    unitCost: 'One API call on a paid plan.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    caveat: 'The free Open-Meteo API is for non-commercial use only; the team needs a paid key, which this checks.',
    async run(ctx) {
      return httpCheck(ctx, { url: `https://customer-api.open-meteo.com/v1/forecast?latitude=${DELHI.lat}&longitude=${DELHI.lon}&current=temperature_2m&apikey=${encodeURIComponent(ctx.v('apiKey'))}` }, {
        what: 'Open-Meteo', ok: 'Open-Meteo answered with current weather.',
        test: (r) => {
          const j = r.json as { current?: unknown; error?: boolean; reason?: string } | null
          if (j?.error) return keyBad(`Open-Meteo refused: ${j.reason ?? 'error'}.`)
          return j?.current ? null : unexpected('Open-Meteo answered without current weather.')
        },
      })
    },
  },
]
