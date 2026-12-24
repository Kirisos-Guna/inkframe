import { useEffect, useState } from 'react'
import { CheckCircle2, FolderOpen, XCircle } from 'lucide-react'
import type { AppSettings, ChecksLevel, Effort, Provider } from '@shared/types'
import { APP_NAME, APP_VERSION } from '@shared/brand'
import { useApp } from '@/store/app'
import { Select } from '@/components/ui'
import { UpdateSettings } from '@/components/Update'
import { useOpenCodeModels } from '@/components/opencode'
import { OPENCODE_DEFAULT, OPENCODE_QUICK_DEFAULT } from '@shared/opencode'
import { useWorkBuddyModels } from '@/components/workbuddy'
import { WORKBUDDY_DEFAULT, WORKBUDDY_QUICK_DEFAULT } from '@shared/workbuddy'

export default function Settings() {
  const { settings, status } = useApp()
  const [s, setS] = useState<AppSettings | undefined>(settings)
  useEffect(() => setS(settings), [settings])
  const free = useOpenCodeModels(s?.opencodeModel)
  const wbModels = useWorkBuddyModels(s?.workbuddyModel)
  const [wbAuth, setWbAuth] = useState<Awaited<ReturnType<typeof window.api.workbuddy.auth>> | null>(null)
  useEffect(() => {
    window.api.workbuddy
      .auth()
      .then(setWbAuth)
      .catch(() => {})
  }, [status?.workbuddySignedIn])
  useEffect(() => {
    if (!wbAuth?.signingIn) return
    const t = setInterval(() => {
      window.api.workbuddy
        .auth()
        .then(async (a) => {
          setWbAuth(a)
          if (!a.signingIn) {
            useApp.setState({ status: await window.api.status(), settings: await window.api.settings.get() })
          }
        })
        .catch(() => {})
    }, 2000)
    return () => clearInterval(t)
  }, [wbAuth?.signingIn])
  // The graphics card's video encoder, if FFmpeg can use one (undefined while checking).
  const [gpu, setGpu] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    window.api.gpu.info().then(setGpu, () => setGpu(null))
  }, [])
  if (!s) return null

  const save = async (patch: Partial<AppSettings>) => {
    const next = await window.api.settings.set(patch)
    useApp.setState({ settings: next, status: await window.api.status() })
  }

  const defaultModelFor = (p: Provider) =>
    p === 'Codex'
      ? 'Codex default'
      : p === 'OpenCode'
        ? s.opencodeModel ?? OPENCODE_DEFAULT
        : p === 'WorkBuddy'
          ? s.workbuddyModel ?? WORKBUDDY_DEFAULT
          : 'Opus 5.5'
  const modelsFor = (p: Provider) =>
    p === 'Codex' ? ['Codex default'] : p === 'OpenCode' ? free : p === 'WorkBuddy' ? wbModels : ['Opus 5.5', 'Sonnet 5.5', 'Fable 5.1', 'Haiku 5.5']

  const pathRow = (label: string, key: keyof AppSettings, ok: boolean | undefined, help: string, ext = 'exe') => (
    <div className="flex items-center gap-4 border-t border-line/70 py-4 first:border-0">
      {ok ? <CheckCircle2 size={18} className="shrink-0 text-ok" /> : <XCircle size={18} className="shrink-0 text-accent" />}
      <div className="w-56 shrink-0">
        <div className="text-[15.5px] font-semibold">{label}</div>
        <div className="text-[13px] text-muted">{help}</div>
      </div>
      <input
        className="input text-[14px]"
        value={s[key] as string}
        placeholder="Found automatically"
        onChange={(e) => setS({ ...s, [key]: e.target.value })}
        onBlur={(e) => save({ [key]: e.target.value })}
      />
      <button
        className="btn shrink-0 px-3"
        onClick={async () => {
          const [f] = await window.api.pick.file([
            { name: label, extensions: ext === 'bin' ? ['bin'] : ext === 'any' ? ['*'] : ['exe', 'cmd', 'bat', '*'] }
          ])
          if (f) save({ [key]: f })
        }}
      >
        <FolderOpen size={15} />
      </button>
    </div>
  )

  return (
    <div className="mx-auto max-w-[1000px] px-12 pb-6 pt-12">
      <h1 className="text-[34px] font-bold tracking-tight">Settings</h1>
      <p className="mt-1 text-[17px] text-muted">
        {APP_NAME} {APP_VERSION} runs everything on this computer, with the AI tools you already pay for.
      </p>

      <UpdateSettings />

      <section className="card mt-5 px-7 py-5">
        <div className="text-[19px] font-semibold">Where videos are saved</div>
        <div className="mt-3 flex gap-3">
          <input className="input" value={s.saveDir} readOnly />
          <button
            className="btn shrink-0"
            onClick={async () => {
              const d = await window.api.pick.folder()
              if (d) save({ saveDir: d })
            }}
          >
            Change
          </button>
          <button className="btn shrink-0" onClick={() => window.api.shell.open(s.saveDir)}>
            Open
          </button>
        </div>
      </section>

      <section className="card mt-5 px-7 py-5">
        <div className="mb-4 text-[19px] font-semibold">Made by (default for new videos)</div>
        <div className="grid grid-cols-4 gap-3">
          <Select<Provider>
            value={s.defaultProvider}
            options={['Claude Code', 'Codex', 'OpenCode', 'WorkBuddy']}
            onChange={(v) => save({ defaultProvider: v, defaultModel: defaultModelFor(v) })}
          />
          <Select value={s.defaultModel} options={modelsFor(s.defaultProvider)} onChange={(v) => save({ defaultModel: v })} />
          <Select<string>
            value={`Intelligence: ${s.defaultEffort}`}
            options={['Intelligence: Low', 'Intelligence: Medium', 'Intelligence: High']}
            onChange={(v) => save({ defaultEffort: v.split(': ')[1] as Effort })}
          />
          <Select<string> value={`Checks: ${s.defaultChecks}`} options={['Checks: Off', 'Checks: Low', 'Checks: Medium', 'Checks: High']} onChange={(v) => save({ defaultChecks: v.split(': ')[1] as ChecksLevel })} />
        </div>
      </section>

      <section className="card mt-5 px-7 py-5">
        <div className="text-[19px] font-semibold">OpenCode (free models)</div>
        <div className="mb-4 mt-1 text-[14px] text-muted">
          Optional. Choose OpenCode under Made by or Writing done by to make videos with the free models of the OpenCode desktop app, with no key and no
          plan. The app uses OpenCode's own console tool, the same prompts, checks and automatic fixes as with Claude. The free models are weaker than
          Claude Opus, so the drawings and scripts may be plainer; keep Claude Code for your best videos.
          {status?.opencode === false && <span className="text-accent2"> OpenCode is not on this computer: install the OpenCode desktop app.</span>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[13.5px] text-muted">
            Model (draws, writes, reads pictures)
            <div className="mt-1">
              <Select value={s.opencodeModel ?? OPENCODE_DEFAULT} options={free} onChange={(v) => save({ opencodeModel: v })} />
            </div>
          </label>
          <label className="text-[13.5px] text-muted">
            Checks and small fixes (reads pictures)
            <div className="mt-1">
              <Select value={s.opencodeQuickModel ?? OPENCODE_QUICK_DEFAULT} options={free} onChange={(v) => save({ opencodeQuickModel: v })} />
            </div>
          </label>
        </div>
      </section>

      <section className="card mt-5 px-7 py-5">
        <div className="text-[19px] font-semibold">WorkBuddy AI (free models)</div>
        <div className="mb-4 mt-1 text-[14px] text-muted">
          Optional. Choose WorkBuddy under Made by or Writing done by to use WorkBuddy AI's free models — Kimi-K3.2-Flash by default (0 credits, reads
          pictures and uses tools). Runs through the codebuddy CLI inside the WorkBuddy desktop app. Inkframe keeps its own separate WorkBuddy sign-in, so
          signing in here never changes your WorkBuddy desktop session.
          {status?.workbuddy === false && (
            <span className="text-accent2"> WorkBuddy AI's codebuddy CLI was not found on this computer — install the WorkBuddy AI desktop app, or set its path under Tools below.</span>
          )}
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-line/70 px-4 py-3 text-[14px]">
          {wbAuth?.signingIn ? (
            <>
              <span className="spinner" />
              <span className="text-ink">Finish signing in in your browser…</span>
              <span className="text-muted">A WorkBuddy login page is opening. Sign in there; this updates automatically once it is done.</span>
            </>
          ) : status?.workbuddySignedIn || wbAuth?.signedIn ? (
            <>
              <CheckCircle2 size={16} className="text-ok" />
              <span className="text-ink">
                Signed in{wbAuth?.userName ?? s.workbuddyAccount ? ` as ${wbAuth?.userName ?? s.workbuddyAccount}` : ''}
              </span>
              <button className="btn ml-auto shrink-0 px-3 py-1.5 text-[13px]" onClick={() => window.api.workbuddy.logout().then((a) => window.api.status().then((st) => { setWbAuth(a); useApp.setState({ status: st }) }))}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <span className="text-muted">{status?.workbuddy === false ? 'Not available until WorkBuddy AI is found' : 'Not signed in for Inkframe yet'}</span>
              <button
                className="btn-accent ml-auto shrink-0 px-3 py-1.5 text-[13px]"
                disabled={status?.workbuddy === false}
                onClick={async () => {
                  setWbAuth((a) => (a ? { ...a, signingIn: true, error: undefined } : a))
                  const r = await window.api.workbuddy.login()
                  const [a, st] = await Promise.all([window.api.workbuddy.auth(), window.api.status()])
                  setWbAuth(r.ok ? a : { ...a, signingIn: false, error: r.error ?? a.error })
                  useApp.setState({ status: st })
                }}
              >
                Sign in to WorkBuddy
              </button>
            </>
          )}
        </div>
        {wbAuth?.error && !wbAuth.signingIn && <div className="mb-4 text-[13.5px] text-accent2">{wbAuth.error}</div>}
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[13.5px] text-muted">
            Model (draws, writes, reads pictures)
            <div className="mt-1">
              <Select value={s.workbuddyModel ?? WORKBUDDY_DEFAULT} options={wbModels} onChange={(v) => save({ workbuddyModel: v })} />
            </div>
          </label>
          <label className="text-[13.5px] text-muted">
            Checks and small fixes (reads pictures)
            <div className="mt-1">
              <Select value={s.workbuddyQuickModel ?? WORKBUDDY_QUICK_DEFAULT} options={wbModels} onChange={(v) => save({ workbuddyQuickModel: v })} />
            </div>
          </label>
        </div>
      </section>

      <section className="card mt-5 px-7 py-5">
        <div className="text-[19px] font-semibold">Writing done by</div>
        <div className="mb-4 mt-1 text-[14px] text-muted">Scripts, titles, descriptions and captions.</div>
        <div className="grid grid-cols-4 gap-3">
          <Select<Provider> value={s.writerProvider ?? 'Codex'} options={['Codex', 'Claude Code', 'OpenCode', 'WorkBuddy']} onChange={(v) => save({ writerProvider: v })} />
          {(s.writerProvider ?? 'Codex') === 'Codex' && (
            <Select value={s.writerModel ?? 'Codex default'} options={['Codex default']} onChange={(v) => save({ writerModel: v })} />
          )}
        </div>
        {(s.writerProvider ?? 'Codex') === 'Codex' && !status?.codex && (
          <div className="mt-3 text-[13.5px] text-accent2">Codex is not on this computer, so Claude Code writes instead. Install the Codex app and sign in to use it.</div>
        )}
        {(s.writerProvider ?? 'Codex') === 'WorkBuddy' && !status?.workbuddySignedIn && (
          <div className="mt-3 text-[13.5px] text-accent2">
            WorkBuddy is not signed in for Inkframe yet, so another writer is used for now. Sign in under WorkBuddy AI above.
          </div>
        )}
        <div className="mt-5 text-[15px] font-semibold">Your channel's voice</div>
        <div className="mb-2 mt-0.5 text-[13.5px] text-muted">
          Used for every script (from a topic or recreated), so they all sound like one channel. Who is talking, to whom, words you use or never use, and a line
          that sounds like you.
        </div>
        <textarea
          key={s.scriptVoice ?? ''}
          className="input h-28 resize-none text-[14.5px] leading-relaxed"
          defaultValue={s.scriptVoice ?? ''}
          placeholder={`e.g. A calm, curious engineer explaining to a smart friend who isn't technical. Dry humour, never hype. Says "here's the thing", never "mind-blowing". Ends every video on one sentence worth repeating.\nExample line: "Your question doesn't fly to the cloud. It takes a very long walk."`}
          onBlur={(e) => e.target.value !== (s.scriptVoice ?? '') && save({ scriptVoice: e.target.value })}
        />
      </section>

      <section className="card mt-5 px-7 py-5">
        <label className="flex cursor-pointer items-start gap-3 text-[14.5px]">
          <input type="checkbox" className="mt-1" checked={s.gpu !== false} onChange={(e) => save({ gpu: e.target.checked })} />
          <span>
            Use the graphics card
            <span className="block text-[13.5px] text-muted">
              {gpu === undefined
                ? 'Checking this PC…'
                : gpu
                  ? `Found ${gpu}: the finished video is encoded on it, about twice as fast. The parts are always drawn on the graphics card.`
                  : 'No graphics card encoder FFmpeg can use was found, so the finished video is encoded on the processor. The parts are still drawn on the graphics card.'}
            </span>
          </span>
        </label>
      </section>

      <section className="card mb-10 mt-5 px-7 py-3">
        <div className="pb-1 pt-3 text-[19px] font-semibold">Tools on this computer</div>
        {pathRow('Claude Code', 'claudePath', status?.claude && status.claudeSignedIn, status?.claude && !status.claudeSignedIn ? 'Found, but not signed in. Install the Claude Code CLI, run claude in a terminal and sign in once.' : 'Makes the videos. Install it and sign in once.')}
        {pathRow('Codex', 'codexPath', status?.codex, 'Optional second maker.')}
        {pathRow('OpenCode', 'opencodePath', status?.opencode, 'Optional free maker (opencode-cli.exe inside the OpenCode desktop app).')}
        {pathRow('WorkBuddy CLI', 'workbuddyPath', status?.workbuddy, 'Optional free maker (codebuddy inside the WorkBuddy AI desktop app, or its cli folder).', 'any')}
        {pathRow('whisper.cpp', 'whisperPath', status?.whisper, 'Hears the words in your voiceover. Downloaded the first time.')}
        {pathRow('Whisper model', 'whisperModel', status?.whisper, 'ggml model file (.bin).', 'bin')}
        {pathRow('yt-dlp', 'ytDlpPath', status?.ytDlp, 'Optional. Only for learning styles from links.')}
        <div className="flex items-center gap-4 border-t border-line/70 py-4">
          {status?.ffmpeg ? <CheckCircle2 size={18} className="text-ok" /> : <XCircle size={18} className="text-accent" />}
          <div className="text-[15.5px] font-semibold">FFmpeg</div>
          <div className="text-[13px] text-muted">Built in. Puts the parts and the voiceover together.</div>
        </div>
      </section>
    </div>
  )
}
