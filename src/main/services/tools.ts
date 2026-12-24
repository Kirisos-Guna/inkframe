import { app } from 'electron'
import { execFile } from 'child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'fs'
import { dirname, join } from 'path'
import ffmpegStatic from 'ffmpeg-static'
import type { Status } from '../../shared/types'
import { VC_RUNTIME_DLLS } from '../../shared/whisper'
import { getSettings, libDir } from './store'

export const ffmpegPath = () => (ffmpegStatic as unknown as string).replace('app.asar', 'app.asar.unpacked')

function which(cmd: string): Promise<string | null> {
  return new Promise((res) =>
    execFile('where.exe', [cmd], { windowsHide: true }, (err, out) => {
      // npm puts an extension-less shell script first (for Git Bash); Windows can only start the .exe/.cmd.
      const found = err ? [] : out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      res(found.find((f) => /\.(exe|cmd|bat)$/i.test(f)) ?? null)
    })
  )
}

/** codex.exe that ships inside the Codex desktop app (newest copy). */
function bundledCodex(): string | null {
  const root = join(app.getPath('home'), 'AppData', 'Local', 'OpenAI', 'Codex', 'bin')
  if (!existsSync(root)) return null
  const found = readdirSync(root)
    .map((d) => join(root, d, 'codex.exe'))
    .filter(existsSync)
    .map((f) => ({ f, t: statSync(f).mtimeMs }))
  return found.sort((a, b) => b.t - a.t)[0]?.f ?? null
}

/** Newest Claude Code bundled with the Claude desktop app, if any. */
function bundledClaude(): string | null {
  const root = join(app.getPath('appData'), 'Claude', 'claude-code')
  if (!existsSync(root)) return null
  const found: { f: string; t: number }[] = []
  for (const v of readdirSync(root)) {
    const vd = join(root, v)
    if (!statSync(vd).isDirectory()) continue
    for (const h of readdirSync(vd)) {
      const f = join(vd, h, 'claude.exe')
      if (existsSync(f)) found.push({ f, t: statSync(f).mtimeMs })
    }
  }
  return found.sort((a, b) => b.t - a.t)[0]?.f ?? null
}

const resolved: Record<string, string | null> = {}

export async function claudePath() {
  const s = getSettings()
  if (s.claudePath && existsSync(s.claudePath)) return s.claudePath
  if (resolved.claude === undefined) {
    const home = app.getPath('home')
    const candidates = [join(home, '.local', 'bin', 'claude.exe'), join(app.getPath('appData'), 'npm', 'claude.cmd')]
    resolved.claude = (await which('claude')) ?? candidates.find(existsSync) ?? bundledClaude()
  }
  return resolved.claude
}

export async function codexPath() {
  const s = getSettings()
  if (s.codexPath && existsSync(s.codexPath)) return s.codexPath
  if (resolved.codex === undefined) resolved.codex = (await which('codex')) ?? [join(app.getPath('appData'), 'npm', 'codex.cmd')].find(existsSync) ?? bundledCodex()
  return resolved.codex
}

/**
 * OpenCode's console tool: the copy inside the OpenCode desktop app (its free models need no key there), one on the
 * PATH, or the path set in Settings.
 */
export async function opencodePath() {
  const s = getSettings()
  if (s.opencodePath && existsSync(s.opencodePath)) return s.opencodePath
  if (resolved.opencode === undefined) {
    const desktop = join(app.getPath('home'), 'AppData', 'Local', 'Programs', 'ai.opencode.desktop', 'resources', 'opencode-cli.exe')
    resolved.opencode = [desktop].find(existsSync) ?? (await which('opencode')) ?? null
  }
  return resolved.opencode
}

/**
 * WorkBuddy AI's codebuddy CLI: the script inside the WorkBuddy desktop app (bin/codebuddy, run with node), or the path
 * set in Settings (either the script itself or the app's cli folder).
 */
export async function workbuddyCliPath(): Promise<string | null> {
  const s = getSettings()
  const pickScript = (p: string): string | null => {
    if (!p || !existsSync(p)) return null
    try {
      if (statSync(p).isDirectory()) {
        return [join(p, 'bin', 'codebuddy'), join(p, 'codebuddy')].find((f) => existsSync(f)) ?? null
      }
      return p
    } catch {
      return null
    }
  }
  if (s.workbuddyPath) return pickScript(s.workbuddyPath)
  if (resolved.workbuddy === undefined) {
    const roots = [process.env.ProgramFiles || 'C:\\Program Files', join(app.getPath('home'), 'AppData', 'Local', 'Programs')].map((r) =>
      join(r, 'WorkBuddyAI')
    )
    const rel = join('resources', 'app.asar.unpacked', 'cli', 'bin', 'codebuddy')
    const found: string[] = []
    for (const root of roots) {
      if (!existsSync(root)) continue
      const vdir = join(root, 'versions')
      if (existsSync(vdir)) {
        for (const v of readdirSync(vdir)) found.push(join(vdir, v, rel))
      }
      found.push(join(root, rel))
    }
    const present = found
      .filter(existsSync)
      .map((f) => ({ f, t: statSync(f).mtimeMs }))
      .sort((a, b) => b.t - a.t)
    resolved.workbuddy = present[0]?.f ?? null
  }
  return resolved.workbuddy
}

/** A Node runtime for WorkBuddy's CLI: WorkBuddy's own bundled node, a system node, or Electron's Node mode. */
async function workbuddyNode(): Promise<{ exe: string; extraEnv: Record<string, string> }> {
  if (resolved.workbuddyNode === undefined) {
    const versionsRoot = join(app.getPath('home'), '.workbuddy-ai', 'binaries', 'node', 'versions')
    const bundled: { f: string; t: number }[] = []
    if (existsSync(versionsRoot)) {
      for (const v of readdirSync(versionsRoot)) {
        const f = join(versionsRoot, v, 'node.exe')
        if (existsSync(f)) bundled.push({ f, t: statSync(f).mtimeMs })
      }
    }
    bundled.sort((a, b) => b.t - a.t)
    resolved.workbuddyNode = bundled[0]?.f ?? (await which('node')) ?? ''
  }
  if (resolved.workbuddyNode) return { exe: resolved.workbuddyNode, extraEnv: {} }
  // Electron ships a full Node runtime; ELECTRON_RUN_AS_NODE turns Inkframe's own binary into it.
  return { exe: process.execPath, extraEnv: { ELECTRON_RUN_AS_NODE: '1' } }
}

/** Everything needed to start WorkBuddy's CLI: command, leading args (the script path) and extra env. */
export async function workbuddyCommand(): Promise<{ exe: string; prefix: string[]; extraEnv: Record<string, string> } | null> {
  const script = await workbuddyCliPath()
  if (!script) return null
  const node = await workbuddyNode()
  return { exe: node.exe, prefix: [script], extraEnv: node.extraEnv }
}

/**
 * Inkframe's own isolated home and config for WorkBuddy's CLI. Setting USERPROFILE/HOME here keeps its saved sign-in,
 * keyblob, settings and caches out of WorkBuddy desktop's folders, so the two never overwrite or lock each other.
 */
export const workbuddyHome = () => join(app.getPath('userData'), 'workbuddy-home')
export const workbuddyConfigDir = () => join(workbuddyHome(), '.workbuddy-ai')
/** Where FileAuthenticationStorage saves workbuddy-desktop-ai sessions for that home (see FilePathService). */
export const workbuddyAuthFile = () =>
  join(workbuddyHome(), 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth', 'workbuddy-desktop-ai.info')

/**
 * Clean child environment for WorkBuddy's CLI. Strips parent session/proxy/shim variables (WorkBuddy's sandbox sets
 * HTTP_PROXY and NODE_OPTIONS that break a standalone CLI), keeps ordinary system/proxy variables, and points home and
 * config dirs at Inkframe's isolated folder.
 */
export function workbuddyEnv(cwd: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = { ...process.env }
  for (const k of Object.keys(env)) {
    if (
      k.startsWith('CODEBUDDY_') ||
      k.startsWith('WORKBUDDY_') ||
      k.startsWith('CLAUDECODE') ||
      k.startsWith('ACC_PRODUCT_CONFIG') ||
      k.startsWith('ELECTRON_RUN') ||
      k === 'CLAUDE_CODE_ENTRYPOINT' ||
      k === 'NODE_OPTIONS' ||
      k === 'BASH_ENV' ||
      k === 'PYTHONPATH' ||
      k === 'PYTHONHOME'
    ) {
      delete env[k]
    }
  }
  const home = workbuddyHome()
  const cfg = workbuddyConfigDir()
  mkdirSync(home, { recursive: true })
  mkdirSync(cfg, { recursive: true })
  const root = home.replace(/^([A-Za-z]:)[\\\/].*$/, '$1')
  const noProxy = new Set(
    `${env.NO_PROXY ?? env.no_proxy ?? ''}`
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  )
  noProxy.add('127.0.0.1')
  noProxy.add('localhost')
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    HOMEDRIVE: root,
    HOMEPATH: home.slice(root.length),
    PWD: cwd,
    CODEBUDDY_CONFIG_DIR: cfg,
    WORKBUDDY_CONFIG_DIR: cfg,
    // Only dist/codebuddy-lite-wb.mjs ships inside WorkBuddy's desktop app; force it so TUI/headless names aren't looked up.
    CODEBUDDY_FORCE_LITE_WB_BUNDLE: '1',
    CODEBUDDY_FORCE_HEADLESS_BUNDLE: '1',
    CODEBUDDY_DISABLE_AUTO_MEMORY: '1',
    CLIENT_INFO_IDE_TYPE: 'WorkBuddy',
    CLIENT_INFO_PLATFORM: 'WorkBuddy',
    CLIENT_INFO_PLUGIN_NAME: 'workbuddy-desktop',
    CLIENT_INFO_PRODUCT_NAME: 'WorkBuddy',
    NO_PROXY: [...noProxy].join(','),
    no_proxy: [...noProxy].join(','),
    ...extra
  }
}

let wbSignedOut = false
export const setWorkbuddySignedOut = (v: boolean) => (wbSignedOut = v)
export const workbuddyIsSignedOut = () => wbSignedOut
export const workbuddySignedInNow = () => !wbSignedOut && existsSync(workbuddyAuthFile())

export async function ytDlpPath() {
  const s = getSettings()
  if (s.ytDlpPath && existsSync(s.ytDlpPath)) return s.ytDlpPath
  // Installed by the user, or the copy the app fetched into its library.
  if (resolved.yt === undefined) resolved.yt = (await which('yt-dlp')) ?? [join(libDir('yt-dlp'), 'yt-dlp.exe')].find(existsSync) ?? null
  return resolved.yt
}

/** whisper.cpp lives in the library folder once downloaded, unless the user points somewhere else. */
export function whisperPaths() {
  const s = getSettings()
  const dir = libDir('whisper')
  // main.exe is the old name; newer builds ship it only as a stub that points to whisper-cli.exe.
  const exe = s.whisperPath && existsSync(s.whisperPath) ? s.whisperPath : findFile(dir, ['whisper-cli.exe']) ?? findFile(dir, ['main.exe'])
  const model = s.whisperModel && existsSync(s.whisperModel) ? s.whisperModel : join(dir, 'ggml-base.bin')
  return { dir, exe, model: existsSync(model) ? model : null, modelTarget: join(dir, 'ggml-base.bin'), strongModel: join(dir, 'ggml-medium-q5_0.bin') }
}

/**
 * whisper.cpp's Windows zip links Microsoft's C++ and OpenMP runtime DLLs (MSVCP140, VCRUNTIME140, VCRUNTIME140_1,
 * VCOMP140) but does not include them. On a PC without the Visual C++ Redistributable installed, whisper-cli.exe dies
 * with 0xC0000135 (STATUS_DLL_NOT_FOUND) before printing a single byte. Put Inkframe's bundled official DLLs next to
 * whisper-cli.exe (never overwriting files already beside it, so the four stay a matching set).
 */
export function ensureWhisperRuntime(exe: string): void {
  const dir = dirname(exe)
  const srcDir = join(app.getAppPath(), 'resources', 'vc-runtime')
  for (const dll of VC_RUNTIME_DLLS) {
    const dst = join(dir, dll)
    if (existsSync(dst)) continue
    const src = join(srcDir, dll)
    if (!existsSync(src)) continue
    try {
      copyFileSync(src, dst)
    } catch {
      /* a custom user whisper path may be read-only; transcribe still reports any failure clearly */
    }
  }
}

function findFile(dir: string, names: string[]): string | null {
  if (!existsSync(dir)) return null
  for (const e of readdirSync(dir)) {
    const f = join(dir, e)
    if (names.includes(e.toLowerCase())) return f
    if (statSync(f).isDirectory()) {
      const r = findFile(f, names)
      if (r) return r
    }
  }
  return null
}

export function resetToolCache() {
  for (const k of Object.keys(resolved)) delete resolved[k]
}

/**
 * Set when Claude Code answered that its sign-in is missing or expired (the credentials file can still be there), and
 * cleared when it works again: until then the app shows Claude Code as signed out.
 */
let signedOut = false
export const setClaudeSignedOut = (v: boolean) => (signedOut = v)

export async function getStatus(): Promise<Status> {
  const w = whisperPaths()
  return {
    claude: !!(await claudePath()),
    claudeSignedIn: !signedOut && (existsSync(join(app.getPath('home'), '.claude', '.credentials.json')) || !!process.env.ANTHROPIC_API_KEY),
    codex: !!(await codexPath()),
    opencode: !!(await opencodePath()),
    workbuddy: !!(await workbuddyCliPath()),
    workbuddySignedIn: workbuddySignedInNow(),
    ffmpeg: existsSync(ffmpegPath()),
    whisper: !!(w.exe && w.model),
    ytDlp: !!(await ytDlpPath())
  }
}
