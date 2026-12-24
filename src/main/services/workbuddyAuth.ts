// One-time WorkBuddy AI sign-in for Inkframe's WorkBuddy provider, done in the user's browser without a terminal.
//
// The codebuddy CLI bundled in WorkBuddy has no interactive TUI build (only codebuddy-lite-wb.mjs), so `codebuddy /login`
// is not available. Its `--serve` mode does expose the CLI's own external-link login flow over local HTTP:
//   POST /api/v1/auth/account/login   -> { data: { authUrl } } and starts polling WorkBuddy for the token
//   GET  /api/v1/auth/account/status  -> { data: { authenticated, loginPending?, loginError?, account? } }
// It runs only while signing in, bound to 127.0.0.1 behind a random bearer password, with Inkframe's isolated home and
// config dirs (workbuddyHome / workbuddyConfigDir) so WorkBuddy desktop's own session files are never read or written.
import { shell } from 'electron'
import { spawn, execFile, type ChildProcess } from 'child_process'
import { existsSync, rmSync } from 'fs'
import { randomBytes } from 'crypto'
import { createServer } from 'net'
import {
  setWorkbuddySignedOut,
  workbuddyAuthFile,
  workbuddyCommand,
  workbuddyEnv,
  workbuddyHome,
  workbuddySignedInNow
} from './tools'
import { getSettings, setSettings } from './store'

export interface WorkBuddyAuthState {
  installed: boolean
  signedIn: boolean
  signingIn: boolean
  userName?: string
  error?: string
}

let loginProc: ChildProcess | null = null
let signingIn = false
let loginError: string | undefined
let lastUserName: string | undefined
let browserOpened = false

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => (port ? resolve(port) : reject(new Error('Could not find a free local port'))))
    })
  })
}

function killLoginProc() {
  const p = loginProc
  loginProc = null
  if (p?.pid) {
    try {
      execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {})
    } catch {
      try {
        p.kill()
      } catch {
        /* already gone */
      }
    }
  }
}

async function api(port: number, password: string, method: 'GET' | 'POST', path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      'x-codebuddy-request': '1',
      Authorization: `Bearer ${password}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000)
  })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    /* non-JSON body */
  }
  const inner = json.data && typeof json.data === 'object' && !Array.isArray(json.data) ? (json.data as Record<string, unknown>) : json
  return { status: res.status, ok: res.ok, body: inner }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface OutputTail {
  out: string
  err: string
}

function exitedMessage(myProc: ChildProcess, tail: OutputTail, prefix: string): string {
  const detail = (tail.err || tail.out).trim().split('\n').slice(-4).join(' ').slice(0, 300)
  return `${prefix} (code ${myProc.exitCode})${detail ? `: ${detail}` : ''}`
}

async function runSignInFlow(port: number, password: string, myProc: ChildProcess, tail: OutputTail) {
  // 1 · Wait for the local server to answer.
  const deadlineReady = Date.now() + 45_000
  let ready = false
  let lastStatus: Awaited<ReturnType<typeof api>> | null = null
  while (Date.now() < deadlineReady) {
    if (myProc.exitCode !== null) throw new Error(exitedMessage(myProc, tail, 'WorkBuddy sign-in service exited before it started'))
    try {
      const st = await api(port, password, 'GET', '/api/v1/auth/account/status')
      if (st.status === 200) {
        lastStatus = st
        ready = true
        break
      }
    } catch {
      /* still starting */
    }
    await sleep(400)
  }
  if (!ready) throw new Error('WorkBuddy sign-in service did not start in time.')

  // If Inkframe is already signed in, no need to open the browser again.
  if (lastStatus?.body.authenticated && existsSync(workbuddyAuthFile())) {
    lastUserName = accountLabel(lastStatus.body.account)
    setSettings({ workbuddyAccount: lastUserName ?? '' })
    setWorkbuddySignedOut(false)
    killLoginProc()
    return
  }

  // 2 · Ask the CLI to start external-link login and open the returned WorkBuddy login page in the browser.
  const login = await api(port, password, 'POST', '/api/v1/auth/account/login', {})
  if (!login.ok || typeof login.body.authUrl !== 'string' || !login.body.authUrl) {
    throw new Error(String(login.body.loginError || login.body.error || 'WorkBuddy could not create a sign-in link.'))
  }
  await shell.openExternal(login.body.authUrl)
  browserOpened = true

  // 3 · Wait until the browser sign-in completes and the token file is written.
  const deadlineLogin = Date.now() + 3 * 60_000
  while (Date.now() < deadlineLogin) {
    await sleep(1500)
    if (myProc.exitCode !== null) throw new Error(exitedMessage(myProc, tail, 'WorkBuddy sign-in service stopped before sign-in finished'))
    let st: Awaited<ReturnType<typeof api>> | null = null
    try {
      st = await api(port, password, 'GET', '/api/v1/auth/account/status')
    } catch {
      continue
    }
    if (!st || st.status !== 200) continue
    const b = st.body
    if (b.authenticated && existsSync(workbuddyAuthFile())) {
      lastUserName = accountLabel(b.account)
      setSettings({ workbuddyAccount: lastUserName ?? '' })
      setWorkbuddySignedOut(false)
      killLoginProc()
      return
    }
    // Only trust loginError once loginPending has cleared (a finished attempt that failed or was cancelled).
    if (b.loginError && !b.loginPending) throw new Error(String(b.loginError))
  }
  throw new Error('Sign-in timed out after 3 minutes. Click "Sign in to WorkBuddy" to try again.')
}

function accountLabel(account: unknown): string | undefined {
  if (!account || typeof account !== 'object') return undefined
  const a = account as Record<string, unknown>
  const name = a.userName ?? a.nickname ?? a.userId
  return typeof name === 'string' && name.trim() ? name.trim() : undefined
}

/** Starts (or reuses) a WorkBuddy sign-in. Resolves once the local sign-in service is up, or early with an error. */
export async function startWorkBuddySignIn(): Promise<{ ok: boolean; error?: string }> {
  if (signingIn) return { ok: true }
  killLoginProc()
  signingIn = true
  loginError = undefined
  browserOpened = false
  try {
    const cmd = await workbuddyCommand()
    if (!cmd) throw new Error('WorkBuddy AI is not installed on this computer. Install the WorkBuddy AI desktop app first.')

    const port = await freePort()
    const password = randomBytes(24).toString('hex')
    const myProc = spawn(
      cmd.exe,
      [
        ...cmd.prefix,
        '--serve',
        '--port',
        String(port),
        '--host',
        '127.0.0.1',
        '--auth',
        'password',
        '--no-session-persistence',
        '--strict-mcp-config',
        '--mcp-config',
        '{"mcpServers":{}}'
      ],
      {
        cwd: workbuddyHome(),
        env: workbuddyEnv(workbuddyHome(), { ...cmd.extraEnv, CODEBUDDY_GATEWAY_PASSWORD: password }),
        windowsHide: true
      }
    )
    loginProc = myProc
    const tail: OutputTail = { out: '', err: '' }
    myProc.stdout?.setEncoding('utf8')
    myProc.stderr?.setEncoding('utf8')
    myProc.stdout?.on('data', (d: string) => (tail.out = (tail.out + d).slice(-4000)))
    myProc.stderr?.on('data', (d: string) => (tail.err = (tail.err + d).slice(-4000)))

    // Do not block this IPC call on the browser step: run the rest in the background.
    void runSignInFlow(port, password, myProc, tail).catch((e: Error) => {
      loginError = e.message || 'WorkBuddy sign-in failed.'
      signingIn = false
      killLoginProc()
    })
    // Return once the browser page is open (or sign-in finished without needing one), so the UI's hint is accurate.
    for (let i = 0; i < 160; i++) {
      if (loginError) return { ok: false, error: loginError }
      if (browserOpened || !signingIn) return { ok: true }
      await sleep(250)
    }
    return { ok: true }
  } catch (e) {
    loginError = (e as Error).message || 'Could not start WorkBuddy sign-in.'
    signingIn = false
    killLoginProc()
    return { ok: false, error: loginError }
  }
}

/** Called when WorkBuddy is already signed in locally: nothing to click. */
export function isWorkBuddyLocallySignedIn(): boolean {
  return workbuddySignedInNow()
}

export async function getWorkBuddyAuthState(): Promise<WorkBuddyAuthState> {
  return {
    installed: !!(await workbuddyCommand()),
    signedIn: isWorkBuddyLocallySignedIn(),
    signingIn,
    userName: lastUserName ?? getSettings().workbuddyAccount ?? undefined,
    error: loginError
  }
}

export async function signOutWorkBuddy(): Promise<WorkBuddyAuthState> {
  killLoginProc()
  signingIn = false
  loginError = undefined
  lastUserName = undefined
  try {
    rmSync(workbuddyAuthFile(), { force: true })
  } catch {
    /* nothing to remove */
  }
  setWorkbuddySignedOut(true)
  setSettings({ workbuddyAccount: '' })
  return getWorkBuddyAuthState()
}

/** Stops any half-finished login server (called when Inkframe quits). */
export function stopWorkBuddySignIn() {
  killLoginProc()
  if (signingIn) {
    signingIn = false
    loginError = 'Sign-in was interrupted.'
  }
}
