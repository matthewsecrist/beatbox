# Beatbox features

A tour of everything in the workstation, area by area. For setup and development,
see the [README](../README.md).

## Accounts

Without one, the home page is a new song with every instrument,
factory preset and the arranger working, but **Save** becomes **Sign in to save**,
**Open ▾** lists only the examples, and synth presets and drum kits can't be saved. An unsaved song is kept in
the browser and comes back, still unsaved, once you're signed
in (even if the link opens in another tab of the same browser). Sign-in is by magic link (Better
Auth): enter your email and follow the link you're sent; it works once, for five
minutes. Everything you save (songs, with their loops and arrangement, synth presets
and drum kits) belongs to your account, and nobody else can see or change it unless you
share a song (below). Song, preset and kit names only need to be unique among your own. **My songs** and
**Sign out** are in the header.

## Learn

**Learn** (`/learn`, **Learn** in the header, open to everyone): thirteen short
interactive music lessons written for teenagers with little or no music knowledge.
**The basics**: **Beats and rhythm**, **Notes and the keyboard**, **Steps and
intervals**, **Scales and keys**, **Chords** and **Sound and timbre**. **Reading
music**: **Notes on the staff** (treble and bass clef, ledger lines, sharps and flats,
with a staff that shows the keys you press and a "name that note" game), **Note lengths
and rests** (note values, rests, 4/4 and counting "1 e & a", with a rhythm builder that
plays what you write) and **Sight-reading a tune** (key signatures and a play-along:
press the key for each highlighted note of public-domain tunes). **Making music**:
**Chord and Arp** (the keyboard bar's tools, with a live arp to steer), **Effects**
(reverb, echo, chorus, drive and bitcrusher on a looping riff, and how not to overdo
them), **Melodies and bass lines** (a "no wrong notes" pentatonic grid over drums, bass
and chords) and **Making a song** (sections and energy, with a song sketch that plays
and gives tips on its shape). Each ends with a quiz (ear-training and note-reading
questions are generated fresh each time) and says where to try it in the workstation.
Sheet music is drawn as SVG (`src/lib/learn/Staff.svelte`), so it needs no music font.
The best quiz score per lesson is kept in the browser only. Lessons live in
`src/lib/learn/lessons.ts`; the theory, notation and question generators in
`src/lib/learn/theory.ts`, `notation.ts` and `arrange.ts`; and the lessons' loops play
on the sequencer in `src/lib/learn/sound.ts`.

## My songs and sharing

**Open ▾** lists your songs by name, loading more as you scroll, with the examples in
its own **Examples** tab; the search box at the top searches both.

**My songs** in the header (or **All my songs and sharing…** in **Open ▾**) lists
the songs you've saved, newest change first and 20 to a page, with their views and likes.
**Search your songs** finds them by any part of the name.
**Share** gives a song a link (`/s/<id>`, with an unguessable id) that anyone can open,
signed in or not; **Copy link** copies it, and **Shared** narrows the list to the songs
with a live link. **Stop sharing** makes the link stop working; sharing again makes a
new one, and the song keeps its views and likes. Shared songs are only reachable
through their link: there's no public list of them. **Delete** (after a confirmation)
removes a song for good, along with its link, views and likes.

- A shared song opens listen-only: **Play song**, each section's ▶, the drums' Play,
  its loop pads and the keyboard all play, and every setting can be seen (with its ⓘ),
  but nothing can be changed, recorded or saved.
- A **view** is someone other than the owner opening the link, counted once per person
  per song per day (by account, or a random cookie for signed-out visitors).
- **Likes** need an account: one per person per song, and pressing it again takes it
  back. You can't like your own song. Signing in from **Sign in to like it** comes back
  to the song.
- Opening your own song's link shows it as others see it, with an **Edit it** link.

## Layout

The song bar (Play song, name, Save, **Tempo**, undo/redo, Loops, **Song
settings**, New, Open) stays visible at the top of the screen while you scroll;
Turn on **Song settings → Low CPU mode** if several loops cause crackling or
stutters. It skips oversampling on clean synth notes and uses 2× instead of 4×
on notes that start with Drive. Held notes keep their current processing until
they end. The choice stays in this browser when storage is available. It leaves
your song, shared links, tempo and pad count unchanged.

**Song settings** opens the song's [time signature](#time-signature) and effects:
delay, reverb, sends, bitcrusher, sidechain and compressor. Under it, **Tracks** lists the synth (with a row per loop pad) and the drums,
next to the arrangement: a column per section. Pick
a track's name to open it in the editor below it: the synth's **Sound**, **Pads**, **Mix** and **Voice** tabs, the drums' **Steps**, **Kit** and **Mix** tabs. The keyboard bar (octave, Chord/Arp
and the keys) stays at the bottom whichever track is open.

On a phone the song bar folds into two rows (Loops, Song settings, New and Open become
icons), and the arrangement, drum steps and Kit tab scroll sideways with their track
names kept in view.

- Each instrument track has a **level** (the synth's covers its loop pads), and **M**
  mutes it and **S** solos it, like the drum tracks' own (solo wins over mute). Track
  mute and solo silence the instrument's echo and reverb sends too, and, like the
  drums', are for listening only: they aren't saved with the song.

### Tempo

The song bar's **Tempo** slider sets the tempo for the whole song (a section can
have its own; see [Arrangement](#arrangement)). **Tap** next to it sets the tempo
from the average gap between your last five taps; after a 2 s pause the next tap
starts over, and each run of taps is one undo step.

### Time signature

**Song settings → Time signature** picks how many beats a bar has, for the whole
song: **4/4** (one two three four) or **3/4** (one two three, a waltz). The drum
grid, sections, the metronome and count-in, recording, the piano roll and the Loop
Browser all follow it. Songs saved before it are in 4/4.

Switching is one undo step, and stops playback. Going to 3/4 takes the fourth beat
off every bar of every pattern and edited fill; going back adds an empty one. The
default groove turns into a waltz (kick on 1, snare on 2 and 3) and back. Loops
already on the pads keep their length in beats, so they can drift against the new
bars.

## Synth

**Filter → Vowels** blends three resonant bands into a sound before Drive. Pick
Ah, Eh, Ee, Oh or Oo at each end. Raise **Mix** and slide **Morph** between them.
For a rhythmic sweep, try Talking Bass or the Talking Bass Sweep loop. In Mod,
choose Morph for either LFO. At 50% Morph and full depth the sweep spans both
vowels. The combined movement stops at either end. Sub bypasses the vowel bank,
and Mix at zero keeps the original tone.

**Unison** stacks one to seven copies of each main oscillator on the next note.
**Detune** sets the outer pitch offsets in cents (up to ±50). **Stereo spread**
moves the copies apart. Try Supersaw Lead or Hoover and change both sliders
while holding a note. The keyboard and pads share 24 extra oscillators, including
release tails. New notes use fewer copies when needed. Low CPU uses a single pair.
The sub, noise and plucked strings are never doubled.

**Drift** lets each unison copy wander slowly by up to 15 cents without shifting
the centre pitch. It starts off and needs two or more voices. Try Choir Ahh or
Choir Ooh for sustained vowels, Warm Strings for a slow swell and Tremolo Strings
for a fast volume pulse. Find their loops under Choir and Strings.

Two oscillators (sine, triangle, saw, square; octave, detune, level)
plus a sub and noise, with a pitch envelope,
a drive (distortion), a resonant filter (low-pass, high-pass, band-pass or notch) with
its own envelope, two LFOs, an ADSR envelope and 16 voices. **Drive** distorts the oscillators before the filter. **Amount** at 0 is
clean; turning it up pushes the wave harder into the **Character**'s curve: **Soft**
rounds it off towards a square, **Tube** does too but lopsided, for a warmer sound
with even harmonics, **Hard** cuts it flat for a sharper edge, and **Fold** flips it
back on itself for a wild, metallic tone that keeps changing with the amount. **Mix**
blends the clean sound back in underneath (100% is all driven), so a bass keeps
its weight. Drive keeps the level about even as it goes up. A preset shows off each
character: Buzz Bass and Overdrive Organ (tube), Dirty 808 (soft), Fuzz Lead (hard)
and Fold Growl (fold), and the Loop Browser has loops built on them. It's part of the
sound, so presets and loop pads keep their own. The
filter's **Type** picks what it keeps: **Low** (low-pass, the usual), **High**
(high-pass, thin and airy), **Band** (band-pass, nasal, a wah as it sweeps) or
**Notch** (cuts a slice out, phasey as it moves); the envelope and LFOs move the
cutoff whatever the type, and **Resonance** feels the same for each. Presets show
off each type: Airy Pad, Glass Pluck and Riser (high), Wah Clav, Auto-Wah Lead and
Radio Keys (band), Phaser Pad, Jet Lead and Hollow Bass (notch), with loops built
on them in the Loop Browser. The
filter envelope sweeps the cutoff from each note's start: **Env amount** sets how
far (up to ±4 octaves; negative sweeps down, 0 is off), with its own attack, decay, sustain and
release, so a note can open bright and close down (Acid Bass, Pluck). **Env
velocity** lets softer notes (see the piano roll's velocity lane) open it less: at
100% the sweep follows velocity all the way, off every note sweeps the full amount
(Acid Bass, Pluck, Brass, Electric Piano, Wah Clav, Moog Bass and Glass Pluck have
some). Each LFO
has its own rate, depth and target: **Filter** (wobbles; depth in octaves),
**Pitch** (vibrato, in cents), **Morph** (vowel sweep) or **Amp** (tremolo, as a share of the
level), so a slow filter sweep can run under a fast vibrato. Switching target
keeps the depth at the same point of the new range. Each LFO's **Speed** is **Hz**
(free, the default) or **Sync**: one cycle per **Note** (1/1 to 1/32, dotted or
triplet) at the tempo playing, a section's own included, so it keeps time when the
tempo changes (Dubstep Wobble, Pulse Pad's gate, Riser's stutter, Auto-Wah Lead,
Jet Lead). **Glide** slides each note's
pitch from the last one over its **Time** (up to 1 s; 0 is off): **Legato** only
into a note played while the last is still held (hold one key, press the next:
the 303 slide Acid Bass uses), **Always** into every note. Chords don't slide
within themselves, and the keyboard, the arpeggiator (which lets go of each note
before the next, so it slides only on **Always**) and each loop pad glide
separately. The **Pitch Envelope** (in Advanced → Source) bends each note in from its
**Amount** away (up to ±48 semitones; negative starts below, 0 is off) onto its
pitch over its **Decay**, on top of glide and vibrato: a small, fast drop punches
up an 808 (Dirty 808), a big one makes a laser (Laser) or a zap (Zap). **Sub &
Noise** (also in Advanced → Source) mix two more sources in before the drive: **Sub**,
a sine an octave below Osc 1 that follows its pitch, detune, glide, vibrato and
pitch envelope, for weight under a bass (Reese Bass, Hollow Bass, Sub Pluck Bass,
Garage Bass, Moog Bass); and **Noise**, white noise for breath (Flute, Breathy
Lead), air and hiss (Airy Pad, Vinyl Keys), surf and wind (Ocean Pad, Wind), risers
(Riser) or drums on the keys (Noise Hat, Synth Snare, and Synth Kick, which adds the
sub and a pitch drop). Both are off at 0%, and a note only gets them if it starts with
them turned up. Play it
with the on-screen keyboard or your computer keyboard. It comes
with factory presets (Acid Bass, Dubstep Wobble, Reese Bass, …), and you can
save your own. **Browse presets…** opens a modal with search and **Source**,
**Instrument** and **Genre** filters, like the Loop Browser. Factory tags come
from the library; saved sounds and factory sounds without library tags are
**Unclassified**. **Preview** starts immediately: while a pad's piano roll is
open it plays that loop's notes with the original preset; otherwise it repeats
an example note. The preset's own effects are included, without changing the
song or applying song effects, mute, Chord or Arp. Previewing another sound,
pressing Stop or closing the modal stops it.
**Load** applies the sound to the keyboard, or to the pad whose piano roll is
open, as one undo step. Switch between **Simple** and **Advanced** under **Sound** at any time.
Both views edit the same sound. The device remembers the view and the stars
you give presets in the browser. Use **Favorites** to filter the list.

**Simple** adapts to the current instrument. Try changing the playing style of
Solo Cello, moving between vowel sounds on Talking Bass, or moving Shape on
a wavetable. **Variation** gently changes a few settings in one undo step.
**Reset preset** restores the last loaded or saved sound while editing that target.
With no preset selected, **Reset** restores the default sound.

**Advanced** groups oscillators, strings and pitch under **Source**, filtering,
vowels and the volume envelope under **Tone**, and LFOs and routing under
**Modulation**. **Effects** contains drive, glide, chorus, bitcrusher, delay
and reverb. The filter plot shows the base response before modulation.
Drag A, D and R horizontally and S vertically on the envelope, or use the
arrow keys. Each time control has its own scale.

### Plucked string

**Sound** in **Advanced → Source** switches to a sample-free vibrating-string
source instead of the oscillators, sub and noise. **Brightness** goes from soft
and rounded to crisp and twangy; **Ring time** (0.1–10 s) sets its natural decay
while a note is held. Use a short **Amp Attack** and high **Sustain** for a clear
pluck; letting go damps it with **Release**. The filter, drive, pitch envelope,
bends, glide, LFOs and effects still work, and presets and pads keep their own
source choice. Existing songs remain in **Synth** mode. Clean Guitar, Muted Guitar
and Driven Guitar show it off, with picking, funk chanks and a bent rock riff in
the Loop Browser. This models a plucked string, not a guitar body or automatic
strumming.

### Robot voice

On the **Voice** tab, type up to 200 characters and press **Speak** (or Enter) to
hear a robotic voice say them. Speak again to start over; **Stop**, or the song bar's
Stop, silences it at once. Punctuation makes it pause. It plays at the synth's
**Volume**, through the synth's **Mix** tab and sends. The words are a preview: they
aren't saved with the song. See [how the voice works](lyrics.md#speech).

### Singing

The robot can sing a loop. Open a pad in the piano roll, draw a note for each
syllable, type the words under **Lyrics** and press **Sing**. “Hello robot” needs
four notes.

- The row under the words shows which note each syllable goes on, in order. Too few
  notes, or notes that start together, are pointed out and **Sing** waits until
  they're fixed, so no word is dropped. Spare notes keep the pad's sound.
- To sing only some notes, press **Pick notes** and click them (or press Enter on
  one). **Use every note** goes back.
- Each word stays with its note: move, stretch, bend or change its velocity and the
  voice follows. Long notes hold the vowel, and short ones squeeze the consonants.
  Deleting a note leaves its syllable in the row, marked **no note**.
- One voice sings, so a syllable ends where the next one starts. Leave a gap for a rest.
- Sung notes go through the pad's FX and pan, but not its oscillators, filter,
  envelopes or LFOs.
- The words (up to 500 characters) are saved with the loop, and shared songs sing too.
  **Remove lyrics** gives the notes back to the pad's sound.

Notes around C3 to C4 are the easiest to understand. Hear it in the Loop Browser's
Hello Robot loop, or in the Acid Sunrise example. See [how singing works](lyrics.md#singing).

## ⓘ explanations

Every synth sound control and panel, the Chord/Arp bar, the
drum machine's step edit buttons (Hits, Velocity, Accent, Chance, Ratchet), the
effects and the track levels have an ⓘ. Hover over it (or tap it, or tab to it) for a plain-English
explanation of what it does, written for beginners. The bubbles use the browser's
popover top layer, so sticky tracks and other controls cannot cover or clip them.
The explanations live in `src/lib/help.ts`, and a new setting without one fails the tests.

## Chord and Arp

In the keyboard bar, next to the octave controls. **Chord** makes one key
play a chord built up from it (major, minor, 7th, major/minor 7th, sus2, sus4,
diminished, augmented or power). **Arp** plays the notes you hold (chords
included) one at a time: **Up**, **Down**, **Up-Down** or **Random**, a **Rate**
apart (1/4 to 1/32, with triplets), locked to the song tempo. The first key starts
the pattern on the next step (at once if nothing is playing), and letting go of
every key stops it. Recording a loop keeps the notes that played, so a loop
doesn't need the arp or chord to sound the same. Both settings are saved with the
song (not with presets, which leave them alone).

## Drum machine

Kick, snare, clap, closed and open hat, and tom on a step
grid, plus eight percussion tracks (rim shot, snap, shaker, conga, cowbell, wood
block, ride and crash), with eight patterns (**A–H**). Copy/Paste lets you build
variations, and Randomize, Clear and Reset act on the whole pattern you're editing.
Switching patterns while the drums play changes over on the next bar, starting the
new pattern from its first bar.

- **Bars** makes a pattern 1 to 4 bars long (one undo step): longer, it repeats
  the bars it has; shorter, it drops the ones at the end. The **Bar** buttons
  above the grid page through its bars. A section starts its pattern from the
  first bar and loops it. Reset goes back to the one-bar default groove, and
  songs saved before Bars have one-bar patterns.
- Every pattern also has a **Fill**: one more bar that a section can play last
  (its **Fill** in the arrangement) to roll into the next section. **Pattern /
  Fill** next to A–H switches the grid between the two. A fill starts as the same
  as its pattern's last bar; the first change makes it its own (a snare roll, a
  tom run, a crash), and **Reset** makes it the same again. Every edit, Copy,
  Paste, Clear, Randomize, Euclid and the step locks work on a fill as on a
  pattern; it's on its pattern's grid. While the drums play on their own they
  loop whichever one you're editing, so you can hear a fill as you write it.
  Only fills that differ from their pattern are saved.

- The grid shows the six core tracks and any percussion the pattern uses. **Add
  track** gives another one a row to write into; the **×** on an empty percussion
  row hides it again. Which rows show is a view setting, not saved with the song.
- **Grid** sets how many steps a beat has in the pattern you're editing: **1/16**
  (four, so 16 a bar, or 12 in 3/4), **1/16 triplets** (six, for trap rolls) or
  **1/8 triplets** (three, for shuffles and 12/8). Each pattern keeps its
  own, so a song can switch grids from one section to the next. The grid only
  changes while the pattern is empty (the menu is greyed out otherwise; Clear it
  first), so no hit is ever moved or lost; it's one undo step. Euclid works over
  the grid's steps, and Loop Browser beats, Reset and songs saved before grids
  are 1/16.
- **Length** (the box at the end of each row) sets how many steps that track
  loops over, from 1 up to the whole pattern: hats on 12 against a kick on 16
  drift apart and line up again every three bars (polymeter). Each track keeps
  counting across bar lines from when its pattern started; a new pattern, or a
  new section, starts them all over. Steps past the end are dimmed and silent.
  Lengths are saved per pattern; Copy and Paste carry them, and Clear, Randomize,
  Reset and changing the grid go back to the whole pattern. Each change is one
  undo step.
- **Euclid** spreads a number of hits as evenly as possible over a cycle of steps
  (Bjorklund's algorithm: 3 over 8 is the tresillo, 5 over 8 the cinquillo),
  turned **Rotate** steps later and repeated to fill every bar. Pick a track, and
  **Apply** writes the rhythm into it in the pattern you're editing, as one undo
  step; each step keeps its velocity, accent and other settings.
- **Swing** (50–75%) pushes every second 16th late; 66% is a triplet shuffle.
  It only swings patterns on the 1/16 grid.
- **Humanize** (off to 100%) nudges every hit a little early or late (up to 20 ms)
  and a little softer or louder (up to 30%), different each time round, so a
  programmed beat feels played. It's saved with the song but changes no steps.
- The step edit buttons pick what a click on a step does: **Hits** turns it on
  or off; **Velocity** (100/75/50/25%), **Chance** (the odds it plays each time
  round, same steps) and **Ratchet** (1–4 hits in the step) cycle through their
  values; **Accent** makes it louder. Outside Hits, clicking an off step turns
  it on. A step keeps its settings when switched off. Quieter steps look dimmer,
  a chance below 100% shows a dashed outline, accents a red dot.
- **Lock** gives one step its own **Tune** and **Decay** (parameter locks, as on
  an Elektron): click a step to pick it (it plays, and an off step turns on), then
  set the sliders, which start from the track's own values in the Kit tab.
  The hit plays with those in place of the track's, for melodic toms, an 808 kick
  bassline or one short open hat. **Clear** gives it back the track's settings.
  Locked steps get a blue dot (and show their tune in Lock), keep their locks when
  switched off, and save with the song; each slider drag is one undo step.
- **M** mutes a track and **S** solos it. With any track soloed only the soloed
  ones play (solo wins over mute; several can be soloed); otherwise every unmuted
  track plays. Silenced tracks look dimmer. It applies to the drums' own Play and
  to the arrangement, takes effect on the next step, and isn't saved with the song.
- **Kit** (its own tab) picks a synthesized kit: Classic, 606, 808, 909, Lo-fi or Trap.
  Every track gets the kit's sound, and **Sound** swaps in any other from the
  instrument library: each kit's own kick, snare, hats, clap and tom, plus the
  percussion (808 Cowbell, Bongo, 909 Ride, …), grouped by part, so a song can
  play an 808 kick with a 909 snare. Picking one plays it, and ▶ plays it again.
  Each track also has its own **Tune** (±12 semitones), **Decay** and **Pan**
  (where it sits between the speakers: spread the hats and toms, keep the kick
  and snare in the middle; double-click to centre). Picking a kit resets them all.
- **Save kit** (next to the Kit menu) saves your mix as a kit of your own: the
  kit it started from and every track's sound, tune, decay and pan. Saved kits show
  under **Saved** in the Kit menu, to load into any song; saving under a name you
  already have overwrites that kit. A song keeps its own copy, so changing a saved
  kit later doesn't change songs that used it.
- **Crush** (in the Kit tab) is the drums' own bitcrusher: off, or 12-bit down to
  2-bit for lo-fi grit. It's saved with the song (not with saved kits), and comes
  before the sends, so their echo and reverb are crushed too.

## Loop pads

The synth's **Pads** tab has eight pads. Tap an empty pad to record, then tap it again to
finish.

- If nothing is playing, you get a one-bar count-in; otherwise recording starts
  on the next bar. A metronome clicks while you record.
- Takes are rounded to whole bars.
- Each loop keeps the synth sound it was recorded with, and loops follow tempo
  changes. To give a loop another sound, open it in the piano roll (below).
- A pad started while something else plays joins on the next bar line.
- The arrow in a pad's corner switches it from looping to **playing once** (it
  turns into a 1): a one-shot plays through from the start (on the next bar, as
  any pad) and stops by itself, so a riser, stinger or sound effect doesn't need
  a section of its own. In the arrangement it plays once from the start of each
  section it's in and stays silent for the rest (a section boundary still cuts
  it short). Switching a playing pad to once lets it finish the pass it's on.
  It's saved with the loop, with its notes and sound.

## Piano roll

The pencil on a pad opens its loop as notes (on an empty pad,
it starts an empty one-bar loop to draw in).

- Click to add a note and drag to set its length; drag a note to move it, or its
  right edge to resize. Right-click or double-click deletes it; a focused note
  moves with the arrow keys (Shift: an octave).
- Everything snaps to the grid (1/4 to 1/32). **Quantize** moves note starts to
  it, and − / + change the loop length in bars.
- **Bend** (the **Edit** menu): select a note, then set **Bend in** and/or **Bend out**
  in semitones (±48; 12 is an octave). In starts at that offset and slides onto the
  note; Out leaves the note and reaches that offset at its end. Negative In scoops
  up; negative Out dives down. Each **Time** is in beats and follows the tempo.
  Times longer than the note shrink together to fit without overlapping. Set an
  amount to 0 to turn that end off, or **Clear bend** to remove both. A white line
  on the note shows its pitch; press **Play** to hear it. Bends are saved per note
  and undoable, layer over glide, vibrato and the sound's pitch envelope (sub
  included), and leave the live keyboard alone. Distorted 808 Slide and Neon Fuzz
  Solo in the Loop Browser demonstrate dives and scoops with Dirty 808 and Fuzz Lead.
- **Velocity**: the **Vel** lane under the notes has a bar per note, as tall as
  how hard it plays. Drag up or down over the bars to set them (dragging across
  several paints them; pressing a bar sets just that note, so a chord's notes can
  differ), or focus a bar and use ↑/↓ (5%, Shift: 25%). Softer notes are quieter
  and look fainter. New notes play at full velocity, as do the keyboard and the
  arpeggiator. Some Loop Browser loops have softer ghost notes (funk and disco
  basses, acid lines, busy arps), and some example-song loops have dynamics: accented
  acid lines in Acid Sunrise, pulsing arps in Afterglow Over Ibiza and Midnight
  Arcade, and unevenly played Rhodes chords in Rain on the Tape Deck.
- Edits are heard straight away, even while the pad plays, and are saved with
  the song.
- While a pad is open, the synth's sound controls and presets change that pad's
  own sound instead of the keyboard's ("Editing pad N's sound" shows at the top;
  **Done** goes back to the keyboard). Its notes change as you turn the controls,
  even while it plays; the keyboard keeps its own sound.

## Mix

A tab in each instrument's editor that sets where the whole instrument sits
between the speakers (**Pan**; C is the middle, and moving it one way fades the
other side out, so nothing gets louder) and a 3-band EQ: **EQ low** (a shelf
below 250 Hz), **EQ mid** (a broad bell at 1 kHz) and **EQ high** (a shelf above
4 kHz), each ±12 dB. The synth's covers the keyboard and every loop pad. The EQ
shapes what goes into the effects too; the pan only moves the dry sound, so
echoes and the room stay centred. Saved with the song (not with presets or
kits); double-click a slider to reset it.

The synth's Mix tab also has a **Volume** and a **Pan** for the sound you're editing,
above the **Whole synth** ones: the keyboard's, or a loop pad's own while its piano roll
is open (**Pad N sound**).

**Volume** goes from 0% (silent) to 150%; 100% leaves the sound as it is. It covers
everything the sound plays, its own FX and what it sends to the song's effects included,
and the synth's level in the track list then applies on top. The slider under each filled
pad in the Pads tab is the same setting, so you can balance the pads side by side.

**Pan** lets a guitar sit on the left and keys on the right. It moves
everything that sound plays, its own FX included, and what it sends to the song's
effects (the song's chorus still spreads a little to both sides); the whole synth's
Pan then applies on top.

Like FX, both are part of the sound: presets bring theirs along, and each pad keeps its
own. Older songs and presets stay at 100% and in the middle. Clean Guitar (left), Muted Guitar (right) and Noise
Hat (a little right) come panned, and so do the Loop Browser loops built on them.

## Effects

### Song effects

A delay, a reverb and a chorus shared by the synth (loop pads included) and
the drums, all in **Song settings** in the song bar. **Sends** sets how much of each
instrument goes to each effect (all off in a new song), and each effect's **Mix**
how loud it comes back. The delay's
**Time** is a note value (1/16 to 1/2, with dotted and triplet ones) that follows
the song tempo, with **Feedback** for how many repeats; each repeat comes back a
little darker. **Bounce** keeps the repeats in the middle (**Straight**) or sends
them from side to side (**Ping-pong**: the first from the left, the next from the
right, and so on, each a delay time apart). The reverb's **Size** is how long its tail rings (0.3–6 s). The
**Chorus** adds two copies of the sound, one on each side, whose delay (around
15 ms) an LFO sweeps in opposite directions, so they drift in and out of tune and
spread the sound wide: **Rate** is how fast (0.05–5 Hz), **Depth** how far.
**Type** switches it to a **Flanger**: the same with a 3 ms delay and feedback,
for the metallic jet-plane sweep. Loop Browser previews play through the same effects.

### Synth FX

**Effects** (the synth's own effects, part of its sound like Drive, so presets and loop
pads keep their own): a **Chorus** (the same as the song's, chorus or flanger,
with its own **Rate**, **Depth** and **Mix**), a **Bitcrusher** (off, or 12-bit
down to 2-bit; bit depth only for now: no sample-rate reduction), a **Delay** (a
note-value **Time** at the tempo playing, **Feedback**, **Mix**) and a **Reverb**
(**Size**, **Mix**), all off by default. They play on top of the song's shared
delay, reverb and chorus, so a dub stab can bring its echo and a lo-fi key its
crunch wherever it goes: 8-Bit Lead, Lo-fi Keys and Dub Chord show them off, with
loops built on them in the Loop Browser. Electric Piano, Strings, Warm Pad and
Supersaw Lead bring their own chorus, and Jet Lead a slow flanger.

### Master bitcrusher

Also in Song settings, it crunches the whole mix, after the
master filter and before the limiter: **Bits** sets how crunchy (12-bit down to
2-bit) and **Mix** how much of the crushed sound replaces the clean one (off in a
new song). Mix is an arrangement lane, so a section can fade the crunch in or out.

### Sidechain

Also in Song settings, it ducks the synth, dry and sends, every time
the kick plays, for the pumping house and trance sound. **Amount** is how far it
drops (off in a new song; a softer kick ducks it less) and **Release** how long it
takes to come back, as a note value at the tempo playing (1/4 swells back just as
the next four-on-the-floor kick lands). It follows the kick track wherever it
plays: the drums' own Play, the arrangement and Loop Browser beat previews. A
muted kick track, or muted drums, don't duck it.

### Master stage

Everything (both instruments dry and both effect returns) then goes through the
**Master** stage on its way to the speakers: a glue **Compressor** (off in a new
song; **Amount** lowers its threshold from 0 to −24 dB at 3:1, and its built-in
makeup gain keeps a typical mix about as loud: quiet parts up, peaks down), a DJ
**Filter** (off in the middle; left sweeps a low-pass down from 20 kHz to 100 Hz,
right a high-pass up from 20 Hz to 8 kHz, evenly in pitch, with a little resonance
at the cutoff, for build-ups and breakdowns), then a
fixed limiter at −1 dB and a clipper that bends smoothly from 0.95 and never lets
a sample past 0.984, so stacked sends, feedback and drive can't clip, however hot.
Below the limiter the master stage leaves the sound untouched (the filter, in the
middle, passes everything); the two compressors look ahead, which delays
everything by about 12 ms together.

## Arrangement

The columns next to the tracks are a list of sections, each with a
length in bars, a drum pattern (or none) on the drums' row, and a toggle on each
pad's row. **Play song** plays the sections in order, and every change lands on the
section boundary. The ▶ at the top of a section plays just that one, through to its
end, and then stops; ← and → move a section.

- **Start bar** in an enabled pad cell picks where its loop begins in that section:
  **1** starts at the beginning; **5** reuses the last four bars of an eight-bar loop.
  It wraps to bar 1 at the loop's end, or stops there for a one-shot pad. Only a
  pad starting in that section uses it; a pad carried from the previous section
  keeps its phase. Each section keeps its own start bars, saved with the song
  and included in undo/redo and section copies.
- A section's **Fill** (under its drum pattern) turned **On** plays its
  pattern up to the last bar and that pattern's fill on it, for a drum fill into
  the next section (a one-bar section plays only the fill). **Off** keeps the
  pattern throughout. The switch lands exactly on the bar line, like any pattern
  change.
- A section's **Tempo** plays it at its own speed (60–200 BPM); left empty, it
  follows the song's Tempo slider. Everything (drums, pads, arp, metronome and
  the delay's timing) switches exactly on the section's first beat and back to
  the song tempo after it, including when its ▶ plays it alone. Stopping goes
  back to the song tempo. Pads keep their length in beats, so they speed up
  or slow down with the section.
- **Automate** (under the tracks) adds a lane for a setting to move while the song
  plays: **Synth filter** (shifts every synth sound's cutoff, keys and pads, by
  up to ±4 octaves), **Master filter** (−100 low-pass to +100 high-pass), **Master
  crush** (the master bitcrusher's Mix, in %), the
  synth's and drums' sends to the delay, reverb and chorus, and the delay, reverb
  and chorus **Mix** (in %). **+** in a section gives it a start and an end value (both
  starting at the song's own setting), and the setting ramps in a straight line
  from the section's first beat to its end (the master filter evenly in pitch).
  A section without a value plays the song's own setting from its first beat, so
  a build-up can close the filter and the drop snaps it open. Automation only
  runs in the arrangement (the song, or a section's ▶): a pad or the drums
  played on their own use the song's settings, and stopping the song glides
  everything back to them. While a setting is being ramped, moving its own
  slider waits until the ramp lets go. ✕ on a cell or on a lane removes it
  (the lane from every section, as one undo step); ramps are saved with the song.

## Loop Browser

**Loops** in the song bar opens 156 premade loops (bass, chords,
leads, arps, each with a factory synth sound) and 77 beats across 25 genres, from
house and techno to drill, amapiano and bossa nova (at least 5 loops and 3 beats
each), in one list. It shows only what's in the song's time signature: a song in
3/4 sees the Waltz loops and beats, a 4/4 one the rest. The sidebar searches (name, genre, instrument, synth sound) and
filters by type, genre, instrument and length: ticked labels in one filter widen
the list, different filters narrow it. **+** puts a loop on a pad (the first empty
one, or the one picked under **Add to**; it follows the song tempo) or writes a
beat into the picked drum pattern; either is one undo step. ▶ previews an item in
time with anything already playing (beats with the song's kit, swing and humanize); press
it again, close the browser or press Stop to stop. To add more, add to
`LOOP_SPECS` or `BEAT_SPECS` in `src/lib/library_items.ts`: loops are written as a
16-step-per-bar (12 in 3/4) score (`A3+C4+E4 - - . G3 …`, with a note in brackets, `(G3)`, as a
half-velocity ghost note) and beats as one `x..x` string per drum; the file explains
the notation, and a bad note or bar length fails the tests.

## Songs

The song bar at the top saves everything together: synth, chord and
arp settings, drums, effects, loops and arrangement. **Save** stores the song (a blank name becomes
"Untitled N"). **New** starts a fresh song, and **Open ▾** loads a saved one or
an example; both ask first if you have unsaved changes (see below). An example opens as a new,
unsaved song: change it as you like, and **Save** makes your own copy. **Play song**
plays the arrangement from the start; with no sections yet, it starts the drums and
every recorded pad instead. **Stop** stops whatever is playing.

### Unsaved changes

Every change is autosaved as a draft in your browser about half a second after you make it,
signed in or not. If the page goes away before you save (a swipe back, a closed tab, a
crash), open the same song again and your changes are back, with a choice to drop them and
return to the saved version (or start over, for a new song). There's one draft per saved
song, one per example and one for the new song, and they stay in that browser on that
computer: **Save** is what puts a song in your account.

Leaving with unsaved changes asks first: keep editing, save, or leave (the draft
stays). Only **New** on a song you've never saved loses it, and it says so. Closing or
reloading the tab shows the browser's own version of the question. In browsers that allow it,
a sideways touchpad swipe over the editor no longer goes back a page.

## Undo and redo

**Undo / Redo** (the arrows in the song bar, or Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z)
cover every edit to the song: synth settings and presets, chord and arp, drum steps, kit, tuning, effects,
tempo, time signature, swing, humanize and level, recording or clearing a pad, piano-roll edits and the arrangement. A
slider drag or a burst of typing is one step. The history lasts until you open
another song; the song name keeps the browser's own text undo.

## Computer keyboard

| Keys                                | Action                                                           |
| ----------------------------------- | ---------------------------------------------------------------- |
| `A W S E D F T G Y H U J K O L P ;` | Play notes, C up to the E an octave above (white and black keys) |
| `Z` / `X`                           | Octave down / up                                                 |
| `1`–`8`                             | Loop pads: record, finish, start or stop                         |

Keys are ignored while you're typing in a text field.
