'use client'

import { useActionState, useRef, type ReactNode } from 'react'
import { grafanaAction, kumaAction, teleportAction, type ConnState } from '@/app/settings/actions'
import { Field, Outcome, Submit } from '@/components/auth/form-bits'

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
}: { v: PanelState & { url: string; tokenSet: boolean; metricsDatasourceUid: string; logsDatasourceUid: string }; canEdit: boolean }) {
  const [state, action] = useActionState<ConnState, FormData>(grafanaAction, {})
  const metrics = useRef<HTMLInputElement>(null)
  const logs = useRef<HTMLInputElement>(null)
  const use = (el: HTMLInputElement | null, uid: string) => { if (el) { el.value = uid; el.focus() } }
  return (
    <Panel id="grafana" state={v} lamp={lampOf(state)} canEdit={canEdit}>
      <form action={action} className="grid gap-4 px-5 pb-5 pt-4 md:grid-cols-2">
        <Field id="gf-url" label="Address" name="url" required defaultValue={v.url} placeholder="https://grafana.example.com" spellCheck={false} />
        <Field
          id="gf-token" label="Service account token" name="token" type="password" autoComplete="off" spellCheck={false}
          placeholder={v.tokenSet ? 'Set. Leave blank to keep it.' : 'glsa_…'}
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

export function KumaPanel({ v, canEdit }: { v: PanelState & { url: string; keySet: boolean }; canEdit: boolean }) {
  const [state, action] = useActionState<ConnState, FormData>(kumaAction, {})
  return (
    <Panel id="kuma" state={v} lamp={lampOf(state)} canEdit={canEdit}>
      <form action={action} className="grid gap-4 px-5 pb-5 pt-4 md:grid-cols-2">
        <Field id="uk-url" label="Address" name="url" required defaultValue={v.url} placeholder="http://127.0.0.1:3001" spellCheck={false} />
        <Field
          id="uk-key" label="API key" name="apiKey" type="password" autoComplete="off" spellCheck={false}
          placeholder={v.keySet ? 'Set. Leave blank to keep it.' : 'uk1_…'}
        />
        <div className="space-y-4 md:col-span-2">
          <Buttons hasSaved={v.hasSaved} canEdit={canEdit} />
          <Result state={state} />
        </div>
      </form>
    </Panel>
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
