# Synth voice benchmark (#122)

Run `npm ci`, then `npm run bench:synth` and open the printed origin plus
`/benchmark.html`. This is a standalone development page. It needs no database.
For Android Chrome, forward port 5173 over USB with `adb reverse tcp:5173 tcp:5173`
and use localhost. For Safari on iPhone use a trusted HTTPS development origin
(Web Audio worklets require a secure context).

1. Record commit, device model, OS, browser version, power mode and audio output.
   Close other workloads, lower volume, keep the tab visible and run Classic default
   three times. Copy each JSON result and note audible clicks, gaps or distortion.
2. Repeat on the same hardware with factory sounds as they ship. Record the exact
   preset and settings for stacked unison (#47), moving vowels (#116), choir (#119)
   and simultaneous scans on both oscillators (#117 and #120). Verify both scans
   are actually active. Keep these rows pending until those patches exist.
3. For an end-to-end check, loop a two-note octave on each of eight pads at
   120 BPM, play repeated four-note chords over them and stop mid-chord.
   Check for stuck notes, replay and compare memory after five cycles. Profile
   audio render capacity in browser audio tools where available. Repeat in
   low CPU mode separately.

## What the page measures

The engine receives eight independent pad sources with their own patch and
a four-note keyboard chord every 500 ms for 16 beats. Each burst asks for
20 notes, forcing four steals at the 16 held-note limit. Gates last about
250 ms with a fixed 750 ms release and reduced master volume. This isolates
the synth from the arranger, UI and shared mixer.

- Held counts exclude releases. Alive counts include tails and voices awaiting
  cleanup callbacks. Counts are sampled after each burst. Check remaining voices
  and output before closing the context. Long preset effects can ring beyond the
  silence check even when voices are gone.
- Late counts starts over 20 ms behind schedule. Scheduling measures main-thread
  note creation. Offline timing covers one second of Strings at 48 kHz. Neither
  measures real-time audio thread CPU. Underruns come from browser playback
  stats. Null means unavailable.
- Heap samples are JS bytes before playback, at stop and after drain. GC timing
  varies and native audio buffers are excluded. A single increase cannot
  establish a leak. Compare repeated runs and retained objects.

## Classic baseline on d1dde9a with counters

Debian 13 cloud VM, AMD EPYC 9V74, two CPU quota, headless Chromium 156
with precise heap reporting, virtual output at 44.1 kHz. Three fresh sessions.

| Run | Median / worst scheduling (ms) | Underruns | Heap change after drain (bytes) | Offline render (ms) |
| --- | ------------------------------ | --------- | ------------------------------- | ------------------- |
| 1   | 19.65 / 89.4                   | 176       | +428982                         | 17.7                |
| 2   | 16.90 / 62.8                   | 94        | +913302                         | 21.4                |
| 3   | 14.30 / 132.6                  | 183       | +933038                         | 40.6                |

All runs peaked at 16 held and 52 alive, had zero late starts and returned
to zero held, zero alive and silent output by the drain check. In a separate
run during linting, 64 voices remained after 1.5 wall seconds. The page now
also waits for 1.5 audio seconds (six wall seconds maximum) to distinguish
a delayed audio clock from missing cleanup. Underruns mean this host cannot
certify glitch-free playback. Physical devices and listening checks remain pending.

A separate offline comparison against the unmodified commit matched all
48,000 samples for Strings, Deep Sub and Electric Piano (MIDI 60, release at
0.75 s). Strings quarter-second RMS was 0.02084, 0.05974, 0.07025, 0.05683.
Compare within the same browser version.

Keep the 16 held-note cap. With two classic tone oscillators per voice, 52
alive already means up to 104 tracked tone oscillators including tails.
For #47 try a shared budget of 32 held tone oscillators first, reducing
extra unison copies before stealing more notes. Track tails separately and
retest on physical devices before increasing that budget. No cap changed here.

## Unison (#47)

The 32 main oscillators for 16 held notes remain available. The synth allows
24 extra oscillators (two full seven-way notes) shared across keyboard and
pads, counting releases until cleanup. This lets a lead use the full stack
without reserving those copies for every note. At most 56 main oscillators
can belong to held notes. As before, single pairs in release tails, sub
oscillators and LFOs are separate. Low CPU disables extra copies.

One run per patch on the same cloud setup as above, with the #47 changes
on 881bc7f. All reached 16 held notes, then zero voices, zero extra
oscillators and silent output after drain.

| Preset          | Peak extras | Peak alive | Median scheduling (ms) | Underruns |
| --------------- | ----------- | ---------- | ---------------------- | --------- |
| Classic default | 0           | 126        | 49.85                  | 794       |
| Supersaw Lead   | 24          | 116        | 42.50                  | 705       |
| Hoover          | 24          | 52         | 22.30                  | 356       |

The virtual output struggled even on Classic. These are stress and cleanup
checks only. Timing varied too much to rank the presets by cost.

## Vowel morphing (#116)

One run per preset on 333131f with the vowel changes in headless Chromium
156 at 44.1 kHz. Both reached 16 held notes with no late burst starts and
drained to zero voices and silent output.

| Preset          | Peak alive | Median scheduling (ms) | Heap change after drain (bytes) | Underruns |
| --------------- | ---------- | ---------------------- | ------------------------------- | --------- |
| Classic default | 68         | 12.45                  | +726290                         | 269       |
| Talking Bass    | 184        | 36.85                  | +1569484                        | 1139      |

These were deliberately dense chords on every pad. The extra cost warrants
a physical-device check before using the effect across a full arrangement.
Keep Mix off for sounds that do not need it. Voices starting at zero Mix
allocate no vowel bank.

For a separate signal check, render Talking Bass offline at 48 kHz for
two seconds at 120 BPM, MIDI 52, key up at 1.7 seconds. The moving note
peaked at 0.119 with maximum adjacent sample change 0.0153 or less. With
both main levels at zero, enabling the sweep left the sub sample-identical.
With LFO depth zero, put each vowel at A with Morph 0 and then at B with
Morph 1. The largest absolute difference was below 0.00007 for all five.

## Ensemble balance (#119)

On eba8f2e with drift enabled for the four new presets, render a four-second
C major chord (MIDI 60, 64, 67) into a six-second stereo OfflineAudioContext at
48 kHz. Measure RMS from seconds 1–4, averaging channel power for stereo and
averaging samples before measuring for mono. Peak covers the entire render.

| Preset          | Stereo RMS | Mono RMS | Peak  |
| --------------- | ---------- | -------- | ----- |
| Strings         | 0.121      | 0.115    | 0.558 |
| Choir Ahh       | 0.095      | 0.081    | 0.389 |
| Choir Ooh       | 0.136      | 0.128    | 0.477 |
| Warm Strings    | 0.112      | 0.095    | 0.465 |
| Tremolo Strings | 0.110      | 0.098    | 0.566 |

These are signal checks in Chromium 156. Drift starts at a random point,
so expect some variation. The new presets were within 2.2 dB of Strings
in stereo and lost less than 1.6 dB when folded to mono.

One run each of the eight-pad stress test on the same virtual output reached
silence with no voices left. Strings, Choir Ahh and Warm Strings reported
792, 1181 and 743 underruns respectively. Choir Ahh had three late bursts,
Warm Strings one and Strings zero. Test on physical hardware before judging
how many choir parts will play comfortably together.

## Twelve wavetable banks (#125)

Debian 13 VM, AMD EPYC 9V74, two CPU quota, headless Chromium 156,
virtual output at 44.1 kHz. Fresh page per run, alternating patches.
Prism Pad scans Glass and Basic Shapes with independent LFOs.
Startup measures synth.ready() including module loading and preparation of
both pluck and wavetable worklets. Both patches pay this cost once per context.

| Patch           | Startup (ms) | Median / worst scheduling (ms) | Late | Underruns | Max alive | Cleanup |
| --------------- | ------------ | ------------------------------ | ---- | --------- | --------- | ------- |
| Classic default | 107.6        | 15.35 / 21.6                   | 0    | 0         | 52        | True    |
| Prism Pad       | 92.3         | 12.75 / 44.3                   | 0    | 85        | 52        | True    |
| Classic default | 107.1        | 9.95 / 23.9                    | 0    | 7         | 52        | True    |
| Prism Pad       | 65.3         | 20.85 / 62.4                   | 0    | 87        | 52        | True    |
| Classic default | 123.9        | 7.15 / 24.2                    | 0    | 8         | 52        | True    |
| Prism Pad       | 90.0         | 11.20 / 25.1                   | 0    | 14        | 52        | True    |

The shared Float32 tables take 1,968,000 bytes per worklet scope
(12 banks × 8 harmonic levels × 5 frames × 1,025 samples × 4 bytes).
The sine lookup adds 8 KiB. Editor previews cache another 164,000 bytes per
viewed bank on the main thread. These figures exclude JS object overhead.
Before caching pitch calculations and skipping per-sample gate checks on
steady blocks, Prism Pad recorded 1,042, 1,152 and 1,048 underruns.
Peak alive counts fell from 164–184 to 52 after the change. All six
runs in the table reached 16 held voices and drained to silence. The VM
still reports underruns, so confirm playback on physical devices before
drawing conclusions about mobile polyphony.

## Lyric vocoder (#140)

Select Circuit Singer to pre-render “sat” and use it to articulate each
pad's octave pair. The eight pads use independent vocoders with a classic
saw and a String wavetable. The four live notes remain instrumental.
Speech preparation finishes before the timed bursts. The vocoding field
in the report confirms the test mode.

Debian 13 VM, two CPU quota, headless Chromium 156, virtual 44.1 kHz
output, alternating patches in fresh pages.

| Patch           | Median / worst scheduling (ms) | Late | Underruns | Max alive | Cleanup |
| --------------- | ------------------------------ | ---- | --------- | --------- | ------- |
| Classic default | 9.80 / 24.4                    | 0    | 53        | 52        | True    |
| Circuit Singer  | 18.00 / 33.9                   | 1    | 236       | 52        | True    |
| Classic default | 12.60 / 54.8                   | 0    | 24        | 52        | True    |
| Circuit Singer  | 12.30 / 45.3                   | 0    | 170       | 52        | True    |
| Classic default | 15.35 / 117.4                  | 0    | 39        | 52        | True    |
| Circuit Singer  | 31.85 / 98.1                   | 1    | 610       | 84        | True    |

These runs measure scheduling and output on the virtual device.
Check pronunciation and real-time playback on physical speakers or headphones.

## Wavetable phase distortion (#126)

Use Phase Current and Phase Current (warp off) in the benchmark selector.
Both use the same two banks, levels and note pattern. Disabling warp also
skips its modulation routes. With warp enabled, LFO 1 drives Bend and
Envelope 1 drives Asymmetric. Three alternating runs on a Debian 13 VM,
two CPU quota, headless Chromium 156 with virtual 44.1 kHz output.

| Warp | Median / worst scheduling (ms) | Late | Underruns | Max alive | Cleanup |
| ---- | ------------------------------ | ---- | --------- | --------- | ------- |
| Off  | 24.45 / 120.5                  | 1    | 902       | 148       | True    |
| On   | 42.55 / 70.6                   | 0    | 1173      | 216       | True    |
| Off  | 54.65 / 291.7                  | 2    | 1227      | 236       | False   |
| On   | 47.60 / 145.1                  | 1    | 1273      | 216       | False   |
| Off  | 30.90 / 184.0                  | 1    | 995       | 148       | True    |
| On   | 38.15 / 248.3                  | 2    | 1181      | 216       | False   |

For a separate render-cost comparison, render two seconds of stereo audio
at 48 kHz in an OfflineAudioContext. Start 16 notes at time zero (MIDI
36 through 66 in steps of two), release at 1.5 seconds and time only
startRendering(). Discard one warm-up pair. Median wall time over the
next three pairs was 652 ms off and 1003 ms on.
These virtual-device results do not establish real-time mobile capacity.

Three runs missed the six-second cleanup deadline. The audio clock advanced
only 0.38–0.45 seconds during those waits, less than the 0.75-second release.
A follow-up pair with a longer timeout allowed both patches to drain to
silence with zero voices after 1.5 wall seconds, without needing the extension.
The device still reported 223 underruns off and 276 on. The original timeouts
remain in the table because the follow-up did not reproduce the same slowdown.

## Clean voices and wavetable rendering

Compared with 8568dd3 in headless Chromium 156 on a shared Linux VM.
Each pair used separate tabs, alternating which version ran first. After
one warm-up pair, the median renderer CPU time over six pairs was

| Patch             |  Before |  After | Reduction |
| ----------------- | ------: | -----: | --------: |
| Classic (default) |  320 ms | 100 ms |       69% |
| Prism Pad         |  895 ms | 635 ms |       29% |
| Phase Current     | 1065 ms | 715 ms |       33% |

Use normal mode with volume 0.04 and a fresh stereo OfflineAudioContext
at 48 kHz for two seconds. Await synth.ready(), schedule 16 notes (MIDI
36 through 66 in steps of two) at zero and release them at 1.5 seconds.
Sum renderer cpuTime from CDP SystemInfo.getProcessInfo before and after
rendering, including the output check and synth cleanup. Check the left
channel for finite, non-silent samples. Exclude patch setup and scheduling.

An experimental pluck worklet change measured 1155 ms before and 1195 ms
after, so it was left out. These figures include browser overhead and vary
with system load. They do not predict live playback underruns on a Mac.
