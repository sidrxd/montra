'use client'

import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { digitaloceanAction, grafanaAction, kumaAction, kumaSignInAction, teleportAction, type ConnState } from '@/app/(app)/settings/actions'
import { Field, Outcome, SECRET_INPUT, Submit } from '@/components/auth/form-bits'

/**
 * The connection forms, one per source page. What a form is given is never a
 * secret, only whether one is set.
 */

interface PanelState {
  /** Where the current values come from, in words. */
  source: string
  /** Something is saved in MONTRA, so "Forget" means something. */
  hasSaved: boolean
}

/** The lamp is lit only by a test that ran: light comes from something measured. */
function lampOf(s: ConnState): 'live' | 'alarm' | undefined {
  if (!s.checks?.length) return undefined
  return s.checks.some((c) => c.lamp === 'alarm') ? 'alarm' : 'live'
}

function Panel({
  id, state, lamp, canEdit, children,
}: { id: string; state: PanelState; lamp?: 'live' | 'alarm'; canEdit: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="cabinet rounded-[4px] p-[5px]">
      <div className="face rounded-[2px]">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-4">
          <span className="led" data-on={lamp} aria-hidden />
          <h2 id={`${id}-title`} className="font-plate text-[18px] font-semibold text-text">Connection</h2>
          <span className="text-[13px] text-text-faint">
            {lamp === 'live' ? 'Last test passed' : lamp === 'alarm' ? 'Last test failed' : 'Not tested since this page opened'}
          </span>
          <span className="tape ml-auto">{state.source}</span>
        </header>
        <fieldset disabled={!canEdit} className="min-w-0">
          {children}
        </fieldset>
      </div>
    </section>
  )
}

function Buttons({ hasSaved, canEdit }: { hasSaved: boolean; canEdit: boolean }) {
  if (!canEdit) return <p className="text-[13px] text-text-faint">Only an admin can change this connection.</p>
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Submit main intent="save" busy="Saving and testing">Save and test</Submit>
      <Submit intent="test" busy="Testing">Test without saving</Submit>
      {hasSaved && <Submit intent="forget" busy="Forgetting" className="sm:ml-auto">Forget saved settings</Submit>}
    </div>
  )
}

function Result({ state }: { state: ConnState }) {
  return (
    <div className="space-y-3 empty:hidden">
      <Outcome ok={state.ok} error={state.error} />
      {state.checks && state.checks.length > 0 && (
        <ul aria-label="Connection checks" className="space-y-1.5 rounded-[3px] bg-rail px-3 py-2.5">
          {state.checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed">
              <span className="led mt-[6px] shrink-0" data-on={c.lamp} aria-hidden />
              <span className="font-plate w-[136px] shrink-0 text-[14px] text-text">{c.label}</span>
              <span className="min-w-0 text-text-dim">{c.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function GrafanaPanel({
  v, canEdit,
}: { v: PanelState & { url: string; tokenSet: boolean; alertsTokenSet?: boolean; metricsDatasourceUid: string; logsDatasourceUid: string }; canEdit: boolean }) {
  const [state, action] = useActionState<ConnState, FormData>(grafanaAction, {})
  const metrics = useRef<HTMLInputElement>(null)
  const logs = useRef<HTMLInputElement>(null)
  const use = (el: HTMLInputElement | null, uid: string) => { if (el) { el.value = uid; el.focus() } }
  return (
    <Panel id="grafana" state={v} lamp={lampOf(state)} canEdit={canEdit}>
      <form action={action} className="grid gap-4 px-5 pb-5 pt-4 md:grid-cols-2">
        <Field id="gf-url" label="Address" name="url" required defaultValue={v.url} placeholder="https://grafana.example.com" spellCheck={false} />
        <Field
          id="gf-token" label="Service account token" name="token" secret
          placeholder={v.tokenSet ? 'Set. Leave blank to keep it.' : 'glsa_…'}
        />
        <Field
          id="gf-alerts-token" label="Alert-editing token (Editor role, optional)" name="alertsToken" secret
          placeholder={v.alertsTokenSet ? 'Set. Leave blank to keep it.' : 'glsa_…'}
          hint="Only used to change alerts. Without it, alerting in MONTRA is read-only."
        />
        <Field
          ref={metrics} id="gf-metrics" label="Metrics datasource UID" name="metricsDatasourceUid" defaultValue={v.metricsDatasourceUid} spellCheck={false}
          hint="Blank picks Grafana’s only metrics datasource, if it has exactly one."
        />
        <Field ref={logs} id="gf-logs" label="Logs datasource UID" name="logsDatasourceUid" defaultValue={v.logsDatasourceUid} spellCheck={false} hint="Optional." />
        <div className="space-y-4 md:col-span-2">
          <Buttons hasSaved={v.hasSaved} canEdit={canEdit} />
          <Result state={state} />
          {state.datasources && state.datasources.length > 0 && (
            <div className="space-y-2">
              <p className="text-[13px] text-text-dim">Datasources Grafana offers this token:</p>
              <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
                {state.datasources.map((d) => (
                  <li key={d.uid} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                    <span className="font-plate text-[15px] text-text">{d.name}</span>
                    <span className="tape">{d.type}</span>
                    <code className="text-[12.5px] text-text-faint">{d.uid}</code>
                    <span className="ml-auto flex gap-1">
                      <button type="button" className="switch h-7" onClick={() => use(metrics.current, d.uid)}>Use for metrics</button>
                      <button type="button" className="switch h-7" onClick={() => use(logs.current, d.uid)}>Use for logs</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </form>
    </Panel>
  )
}

export function KumaPanel({ v, canEdit }: { v: PanelState & { url: string; publicUrl: string; keySet: boolean }; canEdit: boolean }) {
  const [state, action] = useActionState<ConnState, FormData>(kumaAction, {})
  return (
    <Panel id="kuma" state={v} lamp={lampOf(state)} canEdit={canEdit}>
      <form action={action} className="grid gap-4 px-5 pb-5 pt-4 md:grid-cols-2">
        <Field id="uk-url" label="Address" name="url" required defaultValue={v.url} placeholder="http://127.0.0.1:3001" spellCheck={false} />
        <Field
          id="uk-key" label="API key" name="apiKey" secret
          placeholder={v.keySet ? 'Set. Leave blank to keep it.' : 'uk1_…'}
        />
        <Field
          id="uk-public" label="Address people open (optional)" name="publicUrl" className="md:col-span-2" defaultValue={v.publicUrl}
          placeholder="https://kuma.example.com" spellCheck={false}
          hint="Where “Open Uptime Kuma” goes. Needed when the address above is a tunnel only this server can use."
        />
        <div className="space-y-4 md:col-span-2">
          <Buttons hasSaved={v.hasSaved} canEdit={canEdit} />
          <Result state={state} />
        </div>
      </form>
    </Panel>
  )
}

export interface KumaSession { user: string; since: string; by: string }

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })

/**
 * The one sign-in that lets MONTRA add monitors. Shown in Settings, and on the
 * add page while it is missing. Submits by hand, so a wrong code or a refusal
 * never clears what was typed; `action` covers a click before the page's
 * scripts have loaded.
 */
export function KumaSignInPanel({ session, canEdit }: { session: KumaSession | null; canEdit: boolean }) {
  const [state, dispatch, pending] = useActionState<ConnState, FormData>(kumaSignInAction, {})
  const pass = useRef<HTMLInputElement>(null)
  const code = useRef<HTMLInputElement>(null)
  // After a refusal, start where the answer has to change.
  useEffect(() => { if (state.needCode) code.current?.focus(); else if (state.error) pass.current?.focus() }, [state])
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter)
    startTransition(() => dispatch(fd))
  }
  const lamp = state.ok && session ? 'live' : state.error ? 'alarm' : undefined
  return (
    <section aria-labelledby="kuma-signin-title" className="cabinet rounded-[4px] p-[5px]">
      <div className="face rounded-[2px] px-5 pb-5 pt-4">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="led" data-on={lamp} aria-hidden />
          <h2 id="kuma-signin-title" className="font-plate text-[18px] font-semibold text-text">{session ? 'Adding monitors' : 'Sign in to add monitors'}</h2>
          <span className="tape ml-auto">{session ? `Signed in as ${session.user}` : 'Not signed in'}</span>
        </header>
        <form action={dispatch} onSubmit={submit} className="mt-2 space-y-4">
          {session ? (
            <p className="max-w-[72ch] text-[14px] leading-relaxed text-text-dim">
              {session.by} signed MONTRA in on {day(session.since)}, so any MONTRA admin can add monitors. Signing out here makes MONTRA forget it; changing the password in Uptime Kuma ends it everywhere.
            </p>
          ) : (
            <>
              <p className="max-w-[72ch] text-[14px] leading-relaxed text-text-dim">
                MONTRA’s key can only read. Uptime Kuma has one account and no smaller permission for adding, so this uses your Uptime Kuma sign-in, once. The password goes straight to Uptime Kuma and is never saved. MONTRA keeps the session it gets back, encrypted: it could change anything in Uptime Kuma, and MONTRA only ever adds monitors with it.
              </p>
              {canEdit && (
                <fieldset disabled={pending} className="grid min-w-0 gap-4 md:grid-cols-3">
                  <Field id="uk-user" label="Uptime Kuma username" name="username" required {...SECRET_INPUT} />
                  <Field ref={pass} id="uk-pass" label="Uptime Kuma password" name="password" required secret />
                  <Field
                    ref={code} id="uk-code" label="Authenticator code (if it asks for one)" name="code" inputMode="numeric" maxLength={9} {...SECRET_INPUT} autoComplete="one-time-code"
                    error={state.needCode ? 'Enter the 6-digit code from your authenticator app.' : null}
                  />
                </fieldset>
              )}
            </>
          )}
          {!canEdit ? (
            <p className="text-[13px] text-text-faint">Only an admin can change this.</p>
          ) : session ? (
            <div className="flex flex-wrap gap-2">
              <button type="submit" name="intent" value="test" disabled={pending} className="switch">{pending ? 'Working' : 'Test the sign-in'}</button>
              <button type="submit" name="intent" value="forget" disabled={pending} className="switch sm:ml-auto">Sign out</button>
            </div>
          ) : (
            <button type="submit" name="intent" value="signin" disabled={pending} className="switch border-cabinet-edge bg-cabinet text-text">
              {pending && <span className="led" data-on="locate" data-blink aria-hidden />}{pending ? 'Signing in' : 'Sign in to Uptime Kuma'}
            </button>
          )}
          <div className="empty:hidden"><Outcome ok={state.ok} error={state.error} /></div>
        </form>
      </div>
    </section>
  )
}

export function TeleportPanel({
  v, canEdit,
}: { v: PanelState & { identityFile: string; proxy: string; tshPath: string }; canEdit: boolean }) {
  const [state, action] = useActionState<ConnState, FormData>(teleportAction, {})
  return (
    <Panel id="teleport" state={v} lamp={lampOf(state)} canEdit={canEdit}>
      <form action={action} className="grid gap-4 px-5 pb-5 pt-4 md:grid-cols-2">
        <Field id="tp-ident" label="Identity file" name="identityFile" defaultValue={v.identityFile} placeholder="/opt/machine-id/identity" spellCheck={false} hint="Empty uses this machine’s own tsh login." />
        <Field id="tp-proxy" label="Teleport proxy" name="proxy" defaultValue={v.proxy} placeholder="teleport.example.com:443" spellCheck={false} hint="The terminal signs people in here. Also needed with an identity file." />
        <p className="text-[13px] leading-relaxed text-text-faint md:col-span-2">
          The tsh program is <code className="break-all text-[12.5px] text-text-dim">{v.tshPath}</code>. Only the server’s TSH_PATH setting can change it, so no form can point MONTRA at a different program.
        </p>
        <div className="space-y-4 md:col-span-2">
          <Buttons hasSaved={v.hasSaved} canEdit={canEdit} />
          <Result state={state} />
        </div>
      </form>
    </Panel>
  )
}

export function DigitalOceanPanel({ v, canEdit }: { v: PanelState & { tokenSet: boolean }; canEdit: boolean }) {
  const [state, action] = useActionState<ConnState, FormData>(digitaloceanAction, {})
  return (
    <Panel id="digitalocean" state={v} lamp={lampOf(state)} canEdit={canEdit}>
      <form action={action} className="space-y-4 px-5 pb-5 pt-4">
        <Field id="do-token" label="Read-only token" name="token" secret className="max-w-[560px]" placeholder={v.tokenSet ? 'Set. Leave blank to keep it.' : 'dop_v1_…'} hint="Stored encrypted. MONTRA never shows it again." />
        <Buttons hasSaved={v.hasSaved} canEdit={canEdit} />
        <Result state={state} />
      </form>
    </Panel>
  )
}
