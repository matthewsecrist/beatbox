<script lang="ts">
  import type { SynthParams } from './types.js'

  import { getContext } from './audio.js'
  import { lowCpu } from './playback_quality.js'
  import { filterQ } from './synth/engine.js'

  type Stage = 'attack' | 'decay' | 'release' | 'sustain'
  let {
    active = false,
    change,
    kind,
    locked,
    sound
  }: {
    active?: boolean
    change: (key: 'formant_morph' | Stage, value: number) => void
    kind: 'envelope' | 'filter' | 'string' | 'vowel'
    locked: boolean
    sound: SynthParams
  } = $props()
  const stages: Stage[] = ['attack', 'decay', 'sustain', 'release']
  // Allocate a separate horizontal region for each time control so short
  // attacks and long releases both have room for touch interaction.
  const x = $derived([4 + sound.attack * 10, 29 + sound.decay * 10, 62, 73 + sound.release * 5.75])
  const y = $derived(85 - 70 * sound.sustain)
  function drag(e: PointerEvent, key: Stage) {
    const node = e.currentTarget as HTMLButtonElement
    if (!node.hasPointerCapture(e.pointerId) || !node.parentElement || locked) return
    const rect = node.parentElement.getBoundingClientRect()
    const u = (100 * (e.clientX - rect.left)) / rect.width
    const v = (100 * (e.clientY - rect.top)) / rect.height
    const val =
      key === 'attack'
        ? (u - 4) / 10
        : key === 'decay'
          ? (u - 29) / 10
          : key === 'sustain'
            ? (85 - v) / 70
            : (u - 73) / 5.75
    update(key, val)
  }
  function nudge(e: KeyboardEvent, key: Stage) {
    if (!['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'End', 'Home'].includes(e.key)) return
    e.preventDefault()
    const step = e.shiftKey ? 0.1 : 0.01
    update(
      key,
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? 4
          : sound[key] + (['ArrowDown', 'ArrowLeft'].includes(e.key) ? -step : step)
    )
  }
  function update(key: Stage, value: number) {
    const min = key === 'sustain' ? 0 : key === 'release' ? 0.01 : 0.001
    const max = key === 'sustain' ? 1 : key === 'release' ? 4 : 2
    change(key, Math.min(max, Math.max(min, Math.round(value * 1000) / 1000)))
  }
  // An unconnected filter measures the static response without processing audio.
  let probe: BiquadFilterNode | undefined
  function response(p: SynthParams) {
    const node = (probe ??= getContext().createBiquadFilter())
    node.type = p.filter_type
    node.frequency.value = p.filter_cutoff
    node.Q.value = filterQ(p)
    const freq = Float32Array.from({ length: 161 }, (_, i) => 20 * 900 ** (i / 160))
    const magnitude = new Float32Array(freq.length)
    node.getFrequencyResponse(freq, magnitude, new Float32Array(freq.length))
    return Array.from(
      magnitude,
      (m, i) => i + ',' + Math.max(1, Math.min(39, 14 - 10 * Math.log10(Math.max(0.001, m))))
    ).join(' ')
  }
</script>

{#if kind === 'envelope'}
  <div class="relative h-36 rounded-lg bg-zinc-950" role="group" aria-label="Volume envelope">
    <svg class="size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path
        d={'M0 85 L' + x[0] + ' 15 L' + x[1] + ' ' + y + ' H62 L' + x[3] + ' 85 Z'}
        fill="#fbbf2418"
      />
      <polyline
        points={'0,85 ' + x[0] + ',15 ' + x[1] + ',' + y + ' 62,' + y + ' ' + x[3] + ',85'}
        vector-effect="non-scaling-stroke"
        fill="none"
        stroke="#fbbf24"
        stroke-width="2"
      />
    </svg>
    {#each stages as key, i (key)}
      <button
        type="button"
        role="slider"
        aria-label={'Envelope ' + key}
        aria-valuemin={key === 'sustain' ? 0 : key === 'release' ? 0.01 : 0.001}
        aria-valuemax={key === 'sustain' ? 1 : key === 'release' ? 4 : 2}
        aria-valuenow={sound[key]}
        aria-valuetext={key === 'sustain'
          ? Math.round(sound[key] * 100) + '%'
          : sound[key] + ' seconds'}
        aria-orientation={key === 'sustain' ? 'vertical' : 'horizontal'}
        disabled={locked}
        title={key + ' · ' + (key === 'sustain' ? 'drag vertically' : 'drag horizontally')}
        class="absolute grid size-9 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-amber-300"
        style:left={x[i] + '%'}
        style:top={(i === 0 ? 15 : i === 3 ? 85 : y) + '%'}
        onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onpointermove={(e) => drag(e, key)}
        onkeydown={(e) => nudge(e, key)}
      >
        <span
          class="grid size-5 place-items-center rounded-full bg-amber-300 text-xs font-bold text-zinc-950 uppercase"
          >{key[0]}</span
        ></button
      >
    {/each}
  </div>
{:else if kind === 'filter'}
  <div class="rounded-lg bg-zinc-900 p-3 text-xs text-zinc-400">
    <div class="flex justify-between">
      <span>20 Hz</span><span>Filter response · {sound.filter_type}</span><span>18 kHz</span>
    </div>
    <svg class="h-28 w-full" viewBox="0 0 160 40" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 14 H160" stroke="#52525b" vector-effect="non-scaling-stroke" />
      <polyline
        points={response(sound)}
        fill="none"
        stroke="#fbbf24"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  </div>
{:else if kind === 'vowel'}
  <div class="rounded-lg bg-zinc-950 p-5">
    <div class="flex justify-between text-lg font-semibold text-amber-300">
      <span>{sound.formant_a}</span><span>{sound.formant_b}</span>
    </div>
    <input
      type="range"
      id="synth-formant_morph"
      aria-label={'Blend ' + sound.formant_a + ' and ' + sound.formant_b}
      min="0"
      max="1"
      step="0.01"
      value={sound.formant_morph}
      disabled={locked}
      class="mt-3 h-10 w-full accent-amber-400"
      oninput={(e) => change('formant_morph', e.currentTarget.valueAsNumber)}
    />
  </div>
{:else}
  <svg
    viewBox="0 0 320 96"
    class="w-full rounded-lg bg-zinc-950"
    aria-label="String vibration"
    role="img"
  >
    {#each [0, 1, 2, 3] as i (i)}
      <path
        class:vibrate={active && !lowCpu()}
        d={'M12 ' + (24 + i * 16) + ' q148 ' + (i % 2 ? 1 : -1) * (active ? 16 : 3) + ' 296 0'}
        stroke="#fbbf24"
        stroke-width={1 + i * 0.45}
        fill="none"
      />
    {/each}
  </svg>
{/if}

<style>
  @media (prefers-reduced-motion: no-preference) {
    .vibrate {
      transform-box: fill-box;
      transform-origin: center;
      animation: vibrate 0.14s ease-in-out infinite alternate;
    }
    @keyframes vibrate {
      from {
        transform: scaleY(-1);
      }
      to {
        transform: scaleY(1);
      }
    }
  }
</style>
