import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  FileText,
  Folder,
  GraduationCap,
  Lightbulb,
  LineChart,
  Megaphone,
  Mic,
  Paperclip,
  Play,
  Pause,
  Users,
  Music,
  Search,
  Sparkles,
  X
} from 'lucide-react'
import type { Effort, Project, ProjectSettings, Provider, VideoKind } from '@shared/types'
import { APP_NAME } from '@shared/brand'
import { errorText, fmtTime, useApp } from '@/store/app'
import { Chips, Row, Select, StepBadge, Waveform } from '@/components/ui'
import { StylePreview } from '@/components/StylePreview'
import { ScriptWriter } from '@/components/ScriptWriter'
import { VoiceMaker } from '@/components/VoiceMaker'
import { useOpenCodeModels } from '@/components/opencode'
import { OPENCODE_DEFAULT } from '@shared/opencode'
import { useWorkBuddyModels } from '@/components/workbuddy'
import { WORKBUDDY_DEFAULT } from '@shared/workbuddy'

const TEMPLATES: Record<string, string> = {
  Explainer:
    'Explain one idea from the ground up. Start with a question the viewer already has, show the moving parts one at a time, and end on the one sentence they should remember.',
  'Case study':
    'Tell the before and after of one real result. Show the problem, the number that hurt, what changed step by step, and the final number big on screen.',
  'Sales pitch':
    'Open on the pain, show the offer as the obvious fix, prove it with one example, and end with a clear call to action.',
  Story: 'One character, one problem, three beats. Build tension, turn it, and land the payoff in the last part.',
  Tutorial: 'Show how to do it, one step per part. Number each step on screen and show the result at the end.'
}

const KINDS: { kind: VideoKind; sub: string; icon: typeof Lightbulb }[] = [
  { kind: 'Explainer', sub: 'Make an idea click', icon: Lightbulb },
  { kind: 'Story', sub: 'A narrative with a payoff', icon: BookOpen },
  { kind: 'Case study', sub: 'Real results, step by step', icon: LineChart },
  { kind: 'Tutorial', sub: 'Show how to do it', icon: GraduationCap },
  { kind: 'Sales pitch', sub: 'Sell an offer', icon: Megaphone }
]
const TONES = ['Calm', 'Nerdy', 'Energetic', 'Friendly', 'Serious', 'Funny', 'Warm', 'Bold'] as const
const CREATIVITY = [
  { v: 'Faithful', sub: 'Show what is said' },
  { v: 'Balanced', sub: 'A little extra' },
  { v: 'Storytelling', sub: 'Visual metaphors' },
  { v: 'Wild', sub: 'Surprise me' }
] as const
const ENGINES = ['Auto', 'Remotion', 'HyperFrames'] as const
const CAPTIONS = ['Off', 'Clean', 'Bold pop', 'Karaoke'] as const
const SFX = ['Off', 'Subtle', 'Lively'] as const
const LANGS = ['English', 'Tamil'] as const
const MODELS = ['Opus 5.5', 'Sonnet 5.5', 'Fable 5.1', 'Haiku 5.5']
const CODEX_MODELS = ['Codex default']

/** What New video keeps while it is being filled in (this computer only). */
const FORM = 'inkframe:new-video'
interface SavedForm {
  draftId?: string
  script: string | null
  direction: string
  material: string[]
  settings: ProjectSettings
}

const defaultSettings = (): ProjectSettings => ({
  kind: 'Explainer',
  tone: ['Calm', 'Nerdy'],
  creativity: 'Storytelling',
  styleId: 'hand-drawn-board',
  quality: { height: 1080, fps: 60 },
  checks: 'High',
  provider: 'Claude Code',
  model: 'Opus 5.5',
  effort: 'High',
  helpers: false,
  engine: 'Auto',
  captions: 'Off',
  sfx: 'Subtle',
  sfxVolume: 0.6,
  music: null
})

export default function NewVideo() {
  const { settings: app, styles, go, showToast, upsertProject, status } = useApp()
  const free = useOpenCodeModels(app?.opencodeModel)
  const [draft, setDraft] = useState<Project | null>(null)
  const [peaks, setPeaks] = useState<number[]>([])
  const [adding, setAdding] = useState(0)
  const [direction, setDirection] = useState('')
  const [script, setScript] = useState<string | null>(null)
  const [material, setMaterial] = useState<string[]>([])
  const [s, setS] = useState<ProjectSettings>(defaultSettings)
  const wbModels = useWorkBuddyModels(s.provider === 'WorkBuddy' ? s.model : app?.workbuddyModel)
  const [playing, setPlaying] = useState(false)
  const [audio] = useState(() => new Audio())
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const [writing, setWriting] = useState(false)
  const [voicing, setVoicing] = useState(false)
  const [allStyles, setAllStyles] = useState(false)
  const [styleDim, setStyleDim] = useState<'All' | '2D' | '3D'>('All')

  useEffect(() => {
    if (app) setS((x) => ({ ...x, provider: app.defaultProvider, model: app.defaultModel, effort: app.defaultEffort, checks: app.defaultChecks }))
  }, [app?.defaultProvider])

  // A Tamil voiceover gets Tamil on screen and in the title, until the user chooses otherwise.
  useEffect(() => {
    if (draft?.language === 'ta') setS((x) => (x.outputLang ? x : { ...x, outputLang: 'Tamil' }))
  }, [draft?.language])

  // Follow the draft while the voiceover is being heard in the background.
  useEffect(() => {
    if (!draft) return
    return window.api.onProject((p) => p.id === draft.id && setDraft(p))
  }, [draft?.id])

  useEffect(() => {
    audio.onended = () => setPlaying(false)
    return () => audio.pause()
  }, [])

  // Nothing typed here is lost by going to another page or closing the app: the unfinished video comes back.
  const [restored, setRestored] = useState(false)
  useEffect(() => {
    let saved: Partial<SavedForm> = {}
    try {
      saved = JSON.parse(localStorage.getItem(FORM) ?? '{}')
    } catch {
      /* nothing saved */
    }
    ;(async () => {
      try {
        // The draft being worked on, or (nothing saved yet) the newest one with a voiceover.
        const d = saved.draftId ? await window.api.projects.get(saved.draftId) : await window.api.projects.lastDraft()
        const live = d?.draft ? d : undefined
        if (live?.voiceover) {
          setDraft(live)
          audio.src = window.api.media.url(live.voiceover.file)
          window.api.media.peaks(live.voiceover.file).then(setPeaks)
          setAdding(100)
        }
        const script = saved.script !== undefined ? saved.script : live?.script ?? null
        setScript(script)
        setDirection(saved.direction ?? live?.direction ?? '')
        setMaterial(saved.material ?? live?.material ?? [])
        const settings = saved.settings ?? (live?.settings?.styleId ? live.settings : undefined)
        if (settings) setS({ ...defaultSettings(), ...settings })
      } finally {
        setRestored(true)
      }
    })()
  }, [])
  useEffect(() => {
    if (!restored) return
    const form: SavedForm = { draftId: draft?.id, script, direction, material, settings: s }
    try {
      localStorage.setItem(FORM, JSON.stringify(form))
    } catch {
      /* storage full or blocked: the draft below still keeps it */
    }
    // The draft keeps it too (and stays fresh, so it is not cleaned up while being worked on).
    if (!draft) return
    const t = setTimeout(() => window.api.projects.update(draft.id, { script: script ?? undefined, direction, material, settings: s }).catch(() => {}), 800)
    return () => clearTimeout(t)
  }, [restored, draft?.id, script, direction, material, s])

  function startOver() {
    try {
      localStorage.removeItem(FORM)
    } catch {
      /* nothing saved */
    }
    audio.pause()
    setPlaying(false)
    setDraft(null)
    setPeaks([])
    setAdding(0)
    setScript(null)
    setDirection('')
    setMaterial([])
    setS(defaultSettings())
  }

  const words = direction.trim() ? direction.trim().split(/\s+/).length : 0
  const style = styles.find((x) => x.id === s.styleId)
  // Deleted library styles are not offered; a video set to one moves to the first style left.
  const filtered = styles.filter((x) => !x.hidden && (styleDim === 'All' || x.dim === styleDim))
  useEffect(() => {
    const first = styles.find((x) => !x.hidden)
    if (style?.hidden && first) set({ styleId: first.id })
  }, [style?.id, style?.hidden])
  // The chosen style always stays visible, even when the list is short.
  const shownStyles = allStyles ? filtered : [...filtered.slice(0, 8), ...filtered.slice(8).filter((x) => x.id === s.styleId)]
  const set = (patch: Partial<ProjectSettings>) => setS((x) => ({ ...x, ...patch }))

  async function addVoiceover(file: string) {
    setAdding(1)
    const t = setInterval(() => setAdding((a) => Math.min(95, a + 9)), 80)
    try {
      const { duration, peaks } = await window.api.media.probe(file)
      setPeaks(peaks)
      const name = file.split(/[\\/]/).pop()!
      const p = draft
        ? await window.api.projects.update(draft.id, { voiceover: { file, name, duration } })
        : await window.api.projects.create({ draft: true, voiceover: { file, name, duration }, title: name.replace(/\.[^.]+$/, '') })
      setDraft(p)
      audio.src = window.api.media.url(file)
      setAdding(100)
    } catch (e) {
      // Back to the start, with the reason: never stuck on "Adding · 100%".
      setAdding(0)
      useApp.getState().showError(new Error(`Could not add that voiceover: ${errorText(e)}`))
    } finally {
      clearInterval(t)
    }
  }

  async function chooseVoiceover() {
    const [f] = await window.api.pick.file([{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a'] }])
    if (f) addVoiceover(f)
  }

  async function addMaterial() {
    const files = await window.api.pick.file(
      [{ name: 'Material', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'mp4', 'mov', 'pdf', 'txt', 'md', 'csv'] }],
      true
    )
    setMaterial((m) => [...new Set([...m, ...files])])
  }

  async function make() {
    if (!draft) return
    setBusy(true)
    try {
      const title = deriveTitle(direction) || draft.title
      const p = await window.api.projects.update(draft.id, {
        draft: false,
        title,
        direction,
        script: script ?? undefined,
        material,
        settings: s
      })
      upsertProject(p)
      // Made: the next New video starts empty.
      try {
        localStorage.removeItem(FORM)
      } catch {
        /* nothing saved */
      }
      await window.api.job.start(p.id)
      showToast(`${APP_NAME} is making your video`)
      go({ name: 'editor', id: p.id })
    } catch (e) {
      useApp.getState().showError(e)
    } finally {
      setBusy(false)
    }
  }

  const voiceStatus = useMemo(() => {
    if (!draft) return null
    if (draft.transcribing) return 'working'
    if (draft.transcribeError) return 'error'
    return 'done'
  }, [draft])

  const toggleTone = (t: string) =>
    set({ tone: s.tone.includes(t) ? s.tone.filter((x) => x !== t) : [...s.tone, t].slice(-3) })

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-6 px-6 pb-6 pt-12 xl:flex-row xl:px-10 2xl:gap-9 2xl:px-12">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-4">
          <h1 className="text-[34px] font-bold tracking-tight">New video</h1>
          {(draft || script || direction.trim()) && (
            <button className="text-[15px] text-muted hover:text-ink" onClick={startOver} title="Clears this page. The voiceover file stays where it is.">
              Start over
            </button>
          )}
        </div>
        <p className="mt-1 text-[17px] text-muted">
          Write the script and make the voiceover, then tell Claude everything you have in mind. The more you say, the closer the first version.
        </p>

        {/* 1 · Script and voiceover: written here and spoken on this PC, or your own recording */}
        <section
          className={`card mt-7 px-8 py-6 ${drag ? 'ring-2 ring-accent/60' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            const f = e.dataTransfer.files[0]
            if (f) addVoiceover(window.api.pathOf(f))
          }}
        >
          <Header n={1} done={!!draft?.voiceover} title="Script and voiceover" right="Required" />
          {draft?.voiceover && adding >= 100 ? (
            <div className="mt-5 flex items-center gap-5 rounded-xl border border-line bg-[#0f0f11] px-5 py-3.5">
              <button
                onClick={() => {
                  if (playing) audio.pause()
                  else audio.play()
                  setPlaying(!playing)
                }}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-black"
              >
                {playing ? <Pause size={18} fill="black" /> : <Play size={18} fill="black" className="ml-0.5" />}
              </button>
              <div className="min-w-0">
                <div className="truncate text-[16px] font-semibold">{draft.voiceover.name}</div>
                <div className="text-[14px] text-muted">The voiceover · ready</div>
              </div>
              <Waveform peaks={peaks} height={44} className="h-11 min-w-0 flex-1" />
              <button className="px-3 text-[15px] text-muted hover:text-ink" onClick={chooseVoiceover}>
                Replace
              </button>
            </div>
          ) : adding > 0 ? (
            <div className="mt-5 rounded-xl border border-line bg-[#0f0f11] px-5 py-4 text-[16px] font-semibold">Adding the voiceover · {adding}%</div>
          ) : (
            <>
              <div className="mt-5 flex items-center gap-3">
                <button className="btn-accent px-4 py-2.5" onClick={() => setWriting(true)}>
                  <Sparkles size={15} /> Write or recreate a script with AI
                </button>
                <span className="text-[14.5px] text-muted">or paste your own below</span>
              </div>
              <textarea
                className="input mt-3 h-36 resize-none text-[15px] leading-relaxed"
                placeholder="The script to speak. Paste it here, or write it with AI."
                value={script ?? ''}
                onChange={(e) => setScript(e.target.value)}
              />
              <div className="mt-3 flex items-center gap-3">
                <button className="btn-accent px-4 py-2.5" disabled={!script?.trim()} onClick={() => setVoicing(true)}>
                  <AudioLines size={15} /> Make the voiceover
                </button>
                <span className="text-[14.5px] text-muted">{script?.trim() ? 'free, on this PC · English' : 'write or paste the script first'}</span>
              </div>
            </>
          )}
          {voicing && script?.trim() && (
            <VoiceMaker
              script={script}
              onClose={() => setVoicing(false)}
              onDone={(file) => {
                setVoicing(false)
                addVoiceover(file)
              }}
            />
          )}
          {writing && (
            <ScriptWriter
              onClose={() => setWriting(false)}
              onUse={(text, title, dir) => {
                setScript(text)
                // A recreated video comes with a visual direction; otherwise the title is a start.
                if (!direction.trim()) setDirection(dir?.trim() ? `${title ? `${title}. ` : ''}${dir.trim()}` : title)
                setWriting(false)
                // The script is ready: straight on to speaking it.
                if (!draft?.voiceover) setVoicing(true)
              }}
            />
          )}
          {draft?.voiceover && adding >= 100 && (
            <>
              <div className="mt-3 flex items-center gap-2 text-[15px]">
                <FileText size={15} className="text-accent" />
                <button className="font-semibold text-accent" onClick={() => setScript(script === null ? '' : null)}>
                  {script === null ? 'Show the script' : 'Hide the script'}
                </button>
                <span className="text-muted">· names and numbers come out exactly right</span>
              </div>
              {script !== null && (
                <textarea
                  className="input mt-3 h-32 resize-none text-[15px] leading-relaxed"
                  placeholder={`Paste the script you read. ${APP_NAME} lines it up with the words it hears.`}
                  value={script}
                  onChange={(e) => setScript(e.target.value)}
                />
              )}
            </>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14.5px] text-muted">
            <Folder size={15} />
            Saved in {app?.saveDir}
            {!draft && (
              <>
                {' · '}
                <button
                  className="font-semibold text-accent"
                  onClick={async () => {
                    const d = await window.api.pick.folder()
                    if (d) useApp.setState({ settings: await window.api.settings.set({ saveDir: d }) })
                  }}
                >
                  Change
                </button>
              </>
            )}
            {!draft?.voiceover && !adding && (
              <>
                <span className="flex-1" />
                <Mic size={14} />
                <button
                  className="font-semibold text-ink/85 hover:text-ink"
                  onClick={chooseVoiceover}
                  title="An MP3, WAV or M4A you recorded (or drop it on this box). The voice made on this PC speaks English only: record Tamil yourself."
                >
                  Use your own recording
                </button>
              </>
            )}
          </div>
        </section>

        {/* 2 · Direction */}
        <section className="card mt-5 px-8 py-6">
          <Header n={2} done={words >= 5} title="Direction" right="The most important step" />
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            Describe the video like you would to a director: the idea, the scenes you imagine, what to show when. Then pick the
            options below.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <span className="text-[15px] text-muted">Start from a template:</span>
            {Object.keys(TEMPLATES).map((t) => (
              <button key={t} className="chip" onClick={() => setDirection(TEMPLATES[t])}>
                {t}
              </button>
            ))}
          </div>
          <div className="relative mt-4">
            <textarea
              className="input h-[216px] resize-none px-4 py-4 text-[17px] leading-[1.75]"
              placeholder="e.g. One prompt, followed from the phone to the chip and back…"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
            />
            <MentionMenu text={direction} files={material} onPick={(f) => setDirection(direction.replace(/@\w*$/, '@' + base(f) + ' '))} />
          </div>
          <div className="mt-2.5 flex justify-between text-[14px] text-dim">
            <span>{words} words</span>
            <span>Type @ to point at one of your files (add them in step 3)</span>
          </div>

          <div className="mt-6 text-[15px] font-semibold text-ink/90">What kind of video</div>
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
            {KINDS.map(({ kind, sub, icon: Icon }) => (
              <button
                key={kind}
                onClick={() => set({ kind })}
                className={`flex min-w-0 items-start gap-3 rounded-xl border px-4 py-3 text-left ${
                  s.kind === kind ? 'border-accent bg-accent/[.06]' : 'border-line bg-card2 hover:border-[#3a3a40]'
                }`}
              >
                <Icon size={17} className={`mt-1 shrink-0 ${s.kind === kind ? 'text-accent' : 'text-ink/70'}`} />
                <div>
                  <div className="truncate text-[16px] font-medium">{kind}</div>
                  <div className="text-[13px] leading-tight text-muted">{sub}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 2xl:grid-cols-2 2xl:gap-8">
            <div>
              <div className="text-[15px] font-semibold text-ink/90">
                Tone <span className="font-normal text-dim">· up to 3</span>
              </div>
              <div className="mt-3">
                <Chips options={TONES} value={s.tone as (typeof TONES)[number][]} onToggle={toggleTone} />
              </div>
            </div>
            <div>
              <div className="text-[15px] font-semibold text-ink/90">Creativity</div>
              <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
                {CREATIVITY.map((c) => (
                  <button
                    key={c.v}
                    onClick={() => set({ creativity: c.v })}
                    className={`rounded-lg border px-3 py-2 text-left ${
                      s.creativity === c.v ? 'border-accent bg-accent/[.06]' : 'border-line bg-card2'
                    }`}
                  >
                    <div className="text-[14px] font-medium">{c.v}</div>
                    <div className="text-[12px] text-muted">{c.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 3 · Material */}
        <section className="card mt-5 px-8 py-6">
          <Header n={3} done={material.length > 0} title="Material" right="Optional" />
          <p className="mt-3 text-[15px] text-muted">
            Screenshots, logos, charts or clips you want on screen. Point at them with @ in your direction, or drag them onto a part
            later.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {material.map((m) => (
              <span key={m} className="chip flex items-center gap-2">
                <Paperclip size={13} />
                {base(m)}
                <button onClick={() => setMaterial(material.filter((x) => x !== m))}>
                  <X size={13} className="text-muted" />
                </button>
              </span>
            ))}
            <button className="btn" onClick={addMaterial}>
              <Paperclip size={15} /> Add files
            </button>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <div className="text-[15px] font-semibold text-ink/90">Background music</div>
            {s.music ? (
              <>
                <span className="chip flex items-center gap-2">
                  <Music size={13} /> {base(s.music.file)}
                  <button onClick={() => set({ music: null })}>
                    <X size={13} className="text-muted" />
                  </button>
                </span>
                <label className="flex items-center gap-2 text-[14px] text-muted">
                  Volume
                  <input type="range" min={0.05} max={0.6} step={0.05} value={s.music.volume} onChange={(e) => set({ music: { ...s.music!, volume: +e.target.value } })} className="accent-accent" />
                </label>
                <span className="text-[13px] text-dim">It ducks under the voice by itself.</span>
              </>
            ) : (
              <button
                className="btn"
                onClick={async () => {
                  const [m] = await window.api.pick.file([{ name: 'Music', extensions: ['mp3', 'wav', 'm4a', 'ogg'] }])
                  if (m) set({ music: { file: m, volume: 0.25 } })
                }}
              >
                <Music size={15} /> Add music
              </button>
            )}
          </div>
        </section>

        {/* 4 · Look */}
        <section className="card mb-10 mt-5 px-8 py-6">
          <Header n={4} done title="Look" right="Change it any time" />
          <div className="mt-4 flex items-center justify-between">
            <div className="text-[15px] font-semibold text-ink/90">Style</div>
            <div className="flex items-center gap-2">
              {(['All', '2D', '3D'] as const).map((d) => (
                <button key={d} className={`chip px-2.5 py-1 text-[12.5px] ${styleDim === d ? 'chip-on' : ''}`} onClick={() => setStyleDim(d)}>
                  {d}
                </button>
              ))}
              <button className="ml-2 text-[14px] font-semibold text-accent" onClick={() => setAllStyles(!allStyles)}>
                {allStyles ? 'Show fewer' : `Show all ${filtered.length} styles`}
              </button>
            </div>
          </div>
          <FindStyle draft={draft} onFound={(styleId) => set({ styleId })} />
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
            {shownStyles.map((st) => (
              <button
                key={st.id}
                onClick={() => set({ styleId: st.id })}
                className={`overflow-hidden rounded-xl border text-left ${
                  s.styleId === st.id ? 'border-accent' : 'border-line hover:border-[#3a3a40]'
                }`}
              >
                <StylePreviewLazy id={st.id} />
                <div className="flex items-center justify-between px-3 py-2 text-[14px] font-medium">
                  {st.name}
                  {s.styleId === st.id && <Check size={15} className="text-accent" />}
                </div>
              </button>
            ))}
          </div>
          <div className="mt-6 grid grid-cols-1 gap-6 2xl:grid-cols-3">
            <div>
              <div className="text-[15px] font-semibold text-ink/90">Drawn with</div>
              <div className="mt-3">
                <Chips options={ENGINES} value={s.engine ?? 'Auto'} onToggle={(engine) => set({ engine })} size="sm" />
              </div>
              <div className="mt-2 text-[13px] text-dim">
                {(s.engine ?? 'Auto') === 'Auto' ? 'The style decides: React scenes, real 3D, or HTML.' : s.engine === 'HyperFrames' ? 'HTML + GSAP: great for kinetic type, charts and motion graphics.' : 'React scenes: hand-drawn lines and real 3D.'}
              </div>
            </div>
            <div>
              <div className="text-[15px] font-semibold text-ink/90">Captions</div>
              <div className="mt-3">
                <Chips options={CAPTIONS} value={s.captions ?? 'Off'} onToggle={(captions) => set({ captions })} size="sm" />
              </div>
            </div>
            <div>
              <div className="text-[15px] font-semibold text-ink/90">Language on screen</div>
              <div className="mt-3">
                <Chips options={LANGS} value={s.outputLang ?? 'English'} onToggle={(outputLang) => set({ outputLang })} size="sm" />
              </div>
              <div className="mt-2 text-[13px] text-dim">Text in the drawings, the title, description and thumbnail. Tech words stay in English, the way Tamil creators write them.</div>
            </div>
            <div>
              <div className="text-[15px] font-semibold text-ink/90">Sound effects</div>
              <div className="mt-3">
                <Chips options={SFX} value={s.sfx ?? 'Off'} onToggle={(sfx) => set({ sfx })} size="sm" />
              </div>
              <div className="mt-2 text-[13px] text-dim">
                {(s.sfx ?? 'Off') === 'Off' ? 'Only your voice (and music, if you add it).' : s.sfx === 'Lively' ? 'Pops, whooshes and the scratch of the pen as things are drawn.' : 'Pops, whooshes, typing and counters on the big moments.'} Made on this computer, timed to every frame.
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Summary */}
      <aside className="h-fit w-full shrink-0 xl:sticky xl:top-6 xl:w-[380px] 2xl:w-[440px]">
        <div className="card px-7 py-6 xl:mt-[92px]">
          <div className="mb-3 text-[19px] font-semibold">Your video</div>
          <Row k="Voiceover" v={draft?.voiceover ? fmtTime(draft.voiceover.duration) : '—'} />
          <Row k="Parts" v={draft?.words.length ? `about ${Math.max(1, Math.round(draft.voiceover!.duration / 10))}` : '—'} />
          <Row k="Material" v={`${material.length} file${material.length === 1 ? '' : 's'}`} />
          <Row k="Type" v={s.kind} />
          <Row k="Tone" v={s.tone.join(', ') || '—'} />
          <Row k="Creativity" v={s.creativity} />
          <Row k="Style" v={style?.name ?? '—'} />
          <Row k="Language" v={s.outputLang ?? 'English'} />
          <Row k="Captions" v={s.captions ?? 'Off'} />
          <Row k="Sound effects" v={s.sfx ?? 'Off'} />
          <Row
            k="Quality"
            v={
              <select
                className="bg-transparent text-right font-semibold outline-none"
                value={`${s.quality.height}-${s.quality.fps}`}
                onChange={(e) => {
                  const [h, f] = e.target.value.split('-').map(Number)
                  set({ quality: { height: h as 1080, fps: f as 60 } })
                }}
              >
                {['720-30', '1080-30', '1080-60', '2160-30', '2160-60'].map((q) => (
                  <option key={q} value={q} className="bg-card">
                    {q.replace('-', 'p · ').replace('2160p', '4K')} fps
                  </option>
                ))}
              </select>
            }
          />
          <Row
            k="Checks"
            v={
              <select
                className="bg-transparent text-right font-semibold outline-none"
                value={s.checks}
                onChange={(e) => set({ checks: e.target.value as ProjectSettings['checks'] })}
              >
                {['Off', 'Low', 'Medium', 'High'].map((q) => (
                  <option key={q} className="bg-card">
                    {q}
                  </option>
                ))}
              </select>
            }
          />

          <div className="mt-5 rounded-xl border border-line bg-[#101012] px-5 py-4">
            <div className="text-[14.5px] text-muted">Your voiceover</div>
            {!draft ? (
              <>
                <div className="mt-3 h-[3px] w-8 rounded bg-ink" />
                <div className="mt-4 text-[14.5px] text-muted">Drop a voiceover to start</div>
              </>
            ) : voiceStatus === 'working' ? (
              <>
                <div className="mt-1 text-[30px] font-bold tracking-tight">Working…</div>
                <div className="text-[14.5px] text-muted">{draft.transcribeStatus ?? `You can keep writing while ${APP_NAME} listens`}</div>
              </>
            ) : voiceStatus === 'error' ? (
              <>
                <div className="mt-1 text-[22px] font-bold">{fmtTime(draft.voiceover!.duration)}</div>
                <div className="text-[13.5px] text-accent">Could not hear the words: {draft.transcribeError}</div>
                <div className="text-[13px] text-muted">It is tried again when you press Make.</div>
              </>
            ) : (
              <>
                <div className="mt-1 text-[30px] font-bold tracking-tight">{fmtTime(draft.voiceover!.duration)}</div>
                <div className="text-[14.5px] text-muted">
                  Heard {draft.words.length} words{draft.language === 'ta' ? ' in Tamil' : ''} · “{draft.words.slice(0, 7).map((w) => w.w).join(' ')}…”
                </div>
              </>
            )}
          </div>

          <div className="mt-5 flex gap-4">
            <div className="w-16 pt-[78px] text-[14.5px] text-muted">Made by</div>
            <div className="flex-1 space-y-2.5">
              <Select<Provider>
                value={s.provider}
                options={['Claude Code', 'Codex', 'OpenCode', 'WorkBuddy']}
                onChange={(provider) =>
                  set({
                    provider,
                    model:
                      provider === 'Codex'
                        ? CODEX_MODELS[0]
                        : provider === 'OpenCode'
                          ? app?.opencodeModel ?? OPENCODE_DEFAULT
                          : provider === 'WorkBuddy'
                            ? app?.workbuddyModel ?? WORKBUDDY_DEFAULT
                            : 'Opus 5.5'
                  })
                }
              />
              <Select
                value={s.model}
                options={s.provider === 'Codex' ? CODEX_MODELS : s.provider === 'OpenCode' ? free : s.provider === 'WorkBuddy' ? wbModels : MODELS}
                onChange={(model) => set({ model })}
              />
              <Select<string>
                value={`Intelligence: ${s.effort}`}
                options={['Intelligence: Low', 'Intelligence: Medium', 'Intelligence: High']}
                onChange={(v) => set({ effort: v.split(': ')[1] as Effort })}
              />
              <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg border border-line px-3 py-2 text-[14.5px]">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-accent"
                  checked={s.helpers}
                  onChange={(e) => set({ helpers: e.target.checked })}
                />
                <Users size={14} /> Helpers
              </label>
            </div>
          </div>
          {(() => {
            const found =
              s.provider === 'Claude Code' ? status?.claude : s.provider === 'OpenCode' ? status?.opencode : s.provider === 'WorkBuddy' ? status?.workbuddy : status?.codex
            const signedOut =
              (s.provider === 'Claude Code' && status?.claude && !status.claudeSignedIn) ||
              (s.provider === 'WorkBuddy' && status?.workbuddy && !status.workbuddySignedIn)
            const problem =
              found === false
                ? `${s.provider} not found on this computer. Set it in Settings.`
                : signedOut
                  ? s.provider === 'WorkBuddy'
                    ? 'WorkBuddy is not signed in for Inkframe yet. Sign in once under Settings → WorkBuddy AI.'
                    : 'Claude Code is not signed in. Run claude in a terminal and sign in once.'
                  : null
            return (
              <div className={`mt-4 flex items-center gap-2 text-[14.5px] ${problem ? 'text-accent2' : 'text-ok'}`}>
                {problem ? <X size={15} /> : <Check size={15} />}
                {problem ??
                  (s.provider === 'OpenCode'
                    ? 'Runs on a free OpenCode model: no key or plan. Free models are weaker than Claude Opus.'
                    : s.provider === 'WorkBuddy'
                      ? 'Runs on a free WorkBuddy model (Kimi-K3.2-Flash by default): no API key, 0 credits.'
                      : `Runs on your ${s.provider === 'Codex' ? 'ChatGPT' : 'Claude'} plan. No credits to buy.`)}
              </div>
            )
          })()}
          <button
            className="btn-accent mt-4 w-full py-3.5 text-[17px]"
            disabled={!draft?.voiceover || busy || adding < 100}
            onClick={make}
          >
            Make my video <ArrowRight size={17} />
          </button>
        </div>
      </aside>
    </div>
  )
}

function Header({ n, done, title, right }: { n: number; done: boolean; title: string; right: string }) {
  return (
    <div className="flex items-center gap-4">
      <StepBadge n={n} done={done} />
      <div className="flex-1 text-[19px] font-semibold">{title}</div>
      <div className="text-[15px] text-muted">{right}</div>
    </div>
  )
}

function MentionMenu({ text, files, onPick }: { text: string; files: string[]; onPick: (f: string) => void }) {
  const m = text.match(/@(\w*)$/)
  if (!m) return null
  const list = files.filter((f) => base(f).toLowerCase().includes(m[1].toLowerCase()))
  return (
    <div className="absolute bottom-3 left-4 z-30 w-72 rounded-lg border border-line bg-[#141416] py-1 shadow-2xl">
      {list.length === 0 && <div className="px-3 py-2 text-[13px] text-muted">No files yet. Add them in step 3.</div>}
      {list.map((f) => (
        <button key={f} onClick={() => onPick(f)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[14px] hover:bg-white/5">
          <Paperclip size={13} /> {base(f)}
        </button>
      ))}
    </div>
  )
}

const base = (f: string) => f.split(/[\\/]/).pop()!

function deriveTitle(direction: string) {
  const first = direction.split(/[.:\n]/)[0].trim()
  if (!first) return ''
  return first.length > 48 ? first.slice(0, 46).trim() + '…' : first
}

function StylePreviewLazy({ id }: { id: string }) {
  return (
    <div className="aspect-video w-full">
      <StylePreview id={id} />
    </div>
  )
}

/** Searches YouTube for popular videos like this voiceover and learns their look as a new style. */
function FindStyle({ draft, onFound }: { draft: Project | null; onFound: (styleId: string) => void }) {
  const { showToast } = useApp()
  const [status, setStatus] = useState<string | null>(null)
  const session = useRef<string | null>(null)
  const heard = !!draft?.words.length
  useEffect(() => {
    const off = window.api.scout.onStatus((s) => session.current === null && setStatus(s))
    const offLearn = window.api.onLearn(async (l) => {
      if (l.id !== session.current) return
      if (l.status === 'Failed') {
        session.current = null
        setStatus(null)
        showToast(l.error ?? 'Could not learn the style.')
      } else if (l.status === 'Ready to check' && l.styleId) {
        session.current = null
        setStatus(null)
        useApp.setState({ styles: await window.api.styles.list() })
        onFound(l.styleId)
        showToast(`Style ready: ${l.name}`)
      } else setStatus(`Learning the look: ${l.detail}`)
    })
    return () => {
      off()
      offLearn()
    }
  }, [])
  return (
    <div className="mt-3 flex items-center gap-3 rounded-xl border border-line px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold">Find the best style on YouTube</div>
        <div className="truncate text-[13.5px] text-muted">
          {status ?? (draft?.language === 'ta' ? 'Finds popular Tamil videos on your topic and learns their look as a new style.' : 'Finds popular videos on your topic and learns their look as a new style.')}
        </div>
      </div>
      <button
        className="btn shrink-0"
        disabled={!heard || !!status}
        title={heard ? 'Uses a few AI calls, and downloads short clips of the videos' : 'Wait until the voiceover has been heard'}
        onClick={async () => {
          setStatus('Starting…')
          try {
            session.current = (await window.api.scout.start(draft!.id)).id
          } catch (e) {
            setStatus(null)
            useApp.getState().showError(e)
          }
        }}
      >
        {status ? <span className="spinner" /> : <Search size={15} />} {status ? 'Finding…' : 'Find it'}
      </button>
    </div>
  )
}
