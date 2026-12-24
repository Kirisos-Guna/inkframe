import { describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const appRoot = mkdtempSync(join(tmpdir(), 'inkframe-whisper-test-app-'))
mkdirSync(join(appRoot, 'resources', 'vc-runtime'), { recursive: true })
for (const dll of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']) {
  writeFileSync(join(appRoot, 'resources', 'vc-runtime', dll), `bundled-${dll}`)
}

vi.mock('electron', () => ({
  app: { getPath: () => mkdtempSync(join(tmpdir(), 'inkframe-whisper-ud-')), getAppPath: () => appRoot }
}))
vi.mock('../src/main/services/store', () => ({
  libDir: () => mkdtempSync(join(tmpdir(), 'inkframe-whisper-lib-')),
  getSettings: () => ({ whisperPath: '', whisperModel: '' })
}))

const { whisperErrorText, VC_RUNTIME_DLLS } = await import('../src/shared/whisper')
const { ensureWhisperRuntime } = await import('../src/main/services/tools')

describe('whisper.cpp failure messages are never blank', () => {
  it('explains Windows STATUS_DLL_NOT_FOUND (-1073741515 / 0xC0000135) with no stderr output', () => {
    const msg = whisperErrorText({ code: -1073741515, stdout: Buffer.alloc(0), stderr: '' }, false)
    expect(msg).toContain('Visual C++ runtime')
    expect(msg).toContain('0xC0000135')
    expect(msg).not.toMatch(/:\s*$/)
  })

  it('falls back to stdout text when stderr is empty', () => {
    const msg = whisperErrorText({ code: 1, stdout: Buffer.from('some\nfailed in main.c: bad model\n'), stderr: '' }, false)
    expect(msg).toContain('failed in main.c: bad model')
  })

  it('prefers stderr over stdout when stderr has an error', () => {
    const msg = whisperErrorText({ code: 2, stdout: Buffer.from('progress 50%'), stderr: 'model load failed: bad magic' }, false)
    expect(msg).toContain('model load failed: bad magic')
    expect(msg).not.toContain('progress 50%')
  })

  it('explains a run that exited 0 without writing words.json', () => {
    const msg = whisperErrorText({ code: 0, stdout: Buffer.alloc(0), stderr: '' }, false)
    expect(msg).toContain('without writing its word file')
  })

  it('handles access-violation crashes with a clear hint', () => {
    const msg = whisperErrorText({ code: -1073741819, stdout: Buffer.alloc(0), stderr: '' }, false)
    expect(msg).toContain('memory access error')
    expect(msg).toContain('0xC0000005')
  })
})

describe('ensureWhisperRuntime adds the bundled VC++ DLLs next to whisper-cli.exe', () => {
  it('copies all four missing DLLs beside a fake whisper binary without overwriting existing ones', () => {
    const dir = mkdtempSync(join(tmpdir(), 'inkframe-fake-whisper-'))
    const exe = join(dir, 'whisper-cli.exe')
    writeFileSync(exe, 'fake')
    writeFileSync(join(dir, 'msvcp140.dll'), 'user-custom-keep-me')

    ensureWhisperRuntime(exe)

    for (const dll of VC_RUNTIME_DLLS) expect(existsSync(join(dir, dll))).toBe(true)
    expect(readFileSync(join(dir, 'msvcp140.dll'), 'utf8')).toBe('user-custom-keep-me')
    expect(readFileSync(join(dir, 'vcomp140.dll'), 'utf8')).toBe('bundled-vcomp140.dll')
  })
})
