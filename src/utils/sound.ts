import { useSettings } from '../services/settings.js'
import { onRecordingSessionEnd } from '../services/speech/audioSession.js'

// Only confirmed actions call this module. No document-wide click sound or pulse timer.
let context: AudioContext | null = null
let sequence = 0
let last = -Infinity
let output: GainNode | null = null

const reset = () => {
  sequence++
  last = -Infinity
  output?.disconnect()
  output = null
  const old = context
  context = null
  if (old && old.state !== 'closed') void old.close().catch(() => {})
}

export const setupTapSound = () => {
  onRecordingSessionEnd(reset)
  useSettings.subscribe((next, prev) => {
    if (!next.soundEffects && prev.soundEffects) reset()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reset()
  })
  window.addEventListener('pagehide', reset)
}

const play = async (send: boolean) => {
  if (document.hidden || !useSettings.getState().soundEffects) return
  const time = performance.now()
  if (!send && time - last < 75) return
  const token = ++sequence
  last = time
  try {
    const ctx = context ??= new AudioContext({ latencyHint: 'interactive' })
    if (ctx.state !== 'running') await ctx.resume()
    if (token !== sequence || ctx.state !== 'running' || performance.now() - time > 150) return
    const start = ctx.currentTime
    const duration = send ? 0.124 : 0.052
    if (output) output.gain.setTargetAtTime(0, start, 0.004)
    const gain = ctx.createGain()
    output = gain
    gain.connect(ctx.destination)
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(send ? 0.052 : 0.028, start + 0.005)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    const tone = ctx.createOscillator()
    tone.type = 'sine'
    tone.frequency.setValueAtTime(send ? 376 : 485, start)
    tone.frequency.exponentialRampToValueAtTime(send ? 524 : 335, start + duration * 0.55)
    tone.connect(gain)
    tone.onended = () => {
      tone.disconnect()
      gain.disconnect()
      if (output === gain) output = null
    }
    tone.start(start)
    tone.stop(start + duration)
  } catch {
    // An unavailable audio device should never interrupt the action.
    if (token === sequence) reset()
  }
}

export const playSendSound = () => { void play(true) }
export const playSwitchSound = () => { void play(false) }
