// whisper.cpp failure messages: never come back empty, even when Windows kills the process before it can print.

/** The Microsoft runtime DLLs whisper.cpp's MSVC build needs beside whisper-cli.exe. */
export const VC_RUNTIME_DLLS = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']

export interface WhisperRunResult {
  code: number
  stdout: string | { toString(enc?: string): string }
  stderr: string
}

/** Human-readable explanation of a failed whisper.cpp run (r.code is a signed exit code from Node spawn). */
export function whisperErrorText(r: WhisperRunResult, outputWritten: boolean): string {
  const lines = (s: string) =>
    s
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-3)
      .join(' ')
  const stderr = lines(r.stderr || '')
  const stdout = lines(String(r.stdout ?? ''))
  const tail = (stderr || stdout).slice(0, 300)

  if (r.code !== 0) {
    const u = r.code >>> 0
    const hex = `0x${u.toString(16).toUpperCase()}`
    let why = ''
    if (u === 0xc0000135 || u === 0xc0000139) {
      why = `could not start: Microsoft Visual C++ runtime DLLs (${VC_RUNTIME_DLLS.join(', ')}) are missing or mismatched`
    } else if (u === 0xc0000005) {
      why = 'crashed with a memory access error (often a half-downloaded model file; delete the model in the library folder and let it download again)'
    } else if (u === 0xc000001d) {
      why = 'crashed on an unsupported CPU instruction (this whisper.cpp build does not fit this processor)'
    } else if (u === 0xc0000142) {
      why = 'a required Windows DLL failed to initialize'
    }
    return `whisper.cpp failed${why ? ` — ${why}` : ''} (exit code ${r.code}, ${hex})${tail ? `: ${tail}` : ''}`
  }
  if (!outputWritten) {
    return `whisper.cpp finished (exit code 0) without writing its word file${tail ? `: ${tail}` : ', and printed no error text'}`
  }
  return `whisper.cpp failed${tail ? `: ${tail}` : ''}`
}
