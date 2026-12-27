'use client'

import { useActionState } from 'react'
import { confirmTwoStep, resetTwoStep, startTwoStep, stopTwoStep, type FormState } from '@/lib/auth/actions'
import { Field, Outcome, Submit } from '@/components/auth/form-bits'

const CODE = { required: true, autoComplete: 'one-time-code', autoCapitalize: 'none', spellCheck: false } as const

/** Two-step sign-in on Your account: off, being set up, or on. `setup` holds what the app needs, for its owner only. */
export function TwoStepForm({ on, setup }: { on: boolean; setup: { key: string; uri: string; qr: string } | null }) {
  const [state, action] = useActionState<FormState, FormData>(confirmTwoStep, {})
  if (state.recovery) return <RecoveryCodes codes={state.recovery} note={state.ok} />
  if (on) return <TurnOff />
  if (!setup) {
    return (
      <form action={startTwoStep}>
        <Submit main busy="Preparing">Set up two-step sign-in</Submit>
      </form>
    )
  }
  return (
    <div className="flex flex-col gap-5 sm:flex-row">
      {/* A QR code must stay dark on light in both themes, or phones cannot read it. */}
      <svg viewBox={setup.qr.split('|')[0]} role="img" aria-label="QR code for your authenticator app" className="size-[188px] shrink-0 rounded-[3px] bg-white" shapeRendering="crispEdges">
        <path d={setup.qr.split('|')[1]} fill="#000" />
      </svg>
      <form action={action} className="min-w-0 flex-1 space-y-4">
        <ol className="list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-text-dim marker:text-text-faint">
          <li>Open an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password.</li>
          <li>
            Scan the code. On this phone already? <a href={setup.uri} className="text-text underline">Open it in your app</a>, or type this key:{' '}
            <code className="select-all break-all rounded-[2px] bg-rail px-1.5 py-0.5 text-[13px] text-text">{setup.key.match(/.{1,4}/g)?.join(' ')}</code>
          </li>
          <li>Enter the 6 digits the app shows.</li>
        </ol>
        <Field id="ts-code" label="Code from the app" name="code" inputMode="numeric" maxLength={7} className="max-w-[220px]" {...CODE} />
        <Outcome error={state.error} />
        <Submit main busy="Checking">Turn on</Submit>
      </form>
    </div>
  )
}

function RecoveryCodes({ codes, note }: { codes: string[]; note?: string }) {
  return (
    <div className="space-y-4">
      <Outcome ok={note} />
      <p className="max-w-[70ch] text-[14px] leading-relaxed text-text-dim">
        <span className="text-text">Save these recovery codes now.</span> Each one signs you in once if you lose your phone. They are not shown again. Keep them in a password manager, not on this computer’s desktop.
      </p>
      <ul className="grid max-w-[360px] grid-cols-2 gap-x-6 gap-y-1.5 rounded-[3px] bg-rail px-4 py-3 font-mono text-[15px] text-text">
        {codes.map((c) => <li key={c} className="select-all">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="switch border-cabinet-edge bg-cabinet text-text" onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}>Copy all</button>
        <button type="button" className="switch" onClick={() => window.location.reload()}>I have saved them</button>
      </div>
    </div>
  )
}

function TurnOff() {
  const [state, action] = useActionState<FormState, FormData>(stopTwoStep, {})
  return (
    <details>
      <summary className="cursor-pointer text-[14px] text-text-dim hover:text-text">Turn it off, or move it to a new phone</summary>
      <form action={action} className="mt-4 grid gap-4 md:grid-cols-2">
        <Field id="ts-pw" label="Your password" name="current" type="password" required autoComplete="current-password" />
        <Field id="ts-off-code" label="Code from your app, or a recovery code" name="code" maxLength={14} {...CODE} />
        <div className="space-y-3 md:col-span-2">
          <p className="text-[13px] leading-relaxed text-text-faint">For a new phone: turn it off here, then set it up again.</p>
          <Submit busy="Turning off">Turn off</Submit>
          <Outcome ok={state.ok} error={state.error} />
        </div>
      </form>
    </details>
  )
}

/** An admin's way in for someone locked out. */
export function ResetTwoStepForm({ username }: { username: string }) {
  const [state, action] = useActionState<FormState, FormData>(resetTwoStep, {})
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="username" value={username} />
      <Submit main busy="Resetting">Turn off two-step sign-in for {username}</Submit>
      <Outcome ok={state.ok} error={state.error} />
    </form>
  )
}
