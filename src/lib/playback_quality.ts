// A device preference, separate from the song and its undo history.
// Read once at mount, never from the audio scheduler.
const KEY = 'beatbox:low-cpu'
let enabled = false

export function loadLowCpu(): boolean {
  try {
    enabled = localStorage.getItem(KEY) === '1'
  } catch {
    // Storage can be blocked on managed devices. Keep the in-memory choice.
  }
  return enabled
}

export function lowCpu(): boolean {
  return enabled
}

export function setLowCpu(value: boolean): void {
  enabled = value
  try {
    localStorage.setItem(KEY, value ? '1' : '0')
  } catch {
    // Playback still uses this choice until the page is reloaded.
  }
}
