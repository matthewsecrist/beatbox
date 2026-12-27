# English lyric pronunciation

`src/lib/vocals/lyrics.ts` turns text into an ordered sequence for the speech
and singing engines. It does not play audio (see [Speech](#speech) for that). Call it on an edit or before
scheduling playback, outside the audio thread.

```ts
import { convertLyrics } from './vocals/lyrics.js'

const phrase = await convertLyrics('Hello robot!')
const words = await convertLyrics('read read', new Map([[5, 'R IY1 D']]))
```

The first phrase has four syllables and a long pause. The second gives only
the second occurrence of “read” the pronunciation that rhymes with “seed”.
Overrides use the word's start offset. Reconcile offsets after text edits.
Malformed overrides reject with a RangeError.

- Each token retains its raw text and start and end offsets in UTF-16 code
  units. The end is exclusive, so `text.slice(start, end)` recovers the token.
- Words report their source (`dictionary`, `fallback` or `override`). Syllables
  contain ordered phonemes and a numeric stress. Each vowel is a nucleus,
  including diphthongs. Hold this vowel when stretching a note. Consonant-only
  sounds such as “shh” return a single unstressed group without a nucleus.
- Commas, colons, semicolons and en/em dashes signal short pauses. Sentence
  endings, ellipses and line breaks signal long ones. Adjacent marks form
  one pause, with long taking precedence. The player chooses durations.
- Internal apostrophes stay in a word. Hyphens separate words. Digits are
  read individually. Other symbols are ignored. Empty input yields no tokens.

## Phone inventory

The converter uses 39 US English ARPAbet symbols. In dictionary and override
strings, put a digit after each vowel (0 unstressed, 1 primary, 2 secondary).
Output phonemes omit the digit. Consonants never take one.

| Group                 | Symbols                       |
| --------------------- | ----------------------------- |
| Vowels                | AA AE AH AO EH ER IH IY UH UW |
| Diphthongs            | AW AY EY OW OY                |
| Stops                 | B D G K P T                   |
| Affricates            | CH JH                         |
| Fricatives and breath | DH F HH S SH TH V Z ZH        |
| Nasals                | M N NG                        |
| Liquids and glides    | L R W Y                       |

For American English, DH is the voiced sound in “this”, TH is the unvoiced
sound in “thin”, and AH0 commonly represents schwa. Syllabification puts the
longest recognized English consonant cluster at the next syllable's start.

## Speech

`src/lib/vocals/speech.ts` turns the tokens into sound and
`src/lib/vocals/speaker.ts` plays it, for the synth's **Voice** tab.

- `planSpeech(tokens)` gives a timeline of segments: the resonances, voicing, breath
  and noise of each sound, with its length and pitch. Stressed syllables are longer,
  louder and higher, and the last one falls.
- `renderSpeech(segments)` renders it to samples. A pulse train and breath noise pass
  through moving vocal-tract resonances; fricatives and the bursts of stops add
  separately filtered noise. Resonances bend smoothly between neighbouring sounds.
- `createSpeaker()` plays the samples as one source on the audio clock, so timing is
  exact however busy the page is, and stops or restarts it with a short fade.

It uses no recorded samples, speech service or microphone. The starting resonance
values are from Klatt, "Software for a cascade/parallel formant synthesizer" (1980).

Intelligibility was checked with a speech recognizer (PocketSphinx) choosing among
about 2,900 English words, on single words with nothing else to go on. It heard
“hello”, “computer” and “beatbox” correctly, and 35 of 50 common words that had not
been used for tuning (38 of 50 for eSpeak NG on the same words). Words with nasals (M, N, NG)
were misheard most.

## Singing

A loop's `lyrics` hold its text and syllables (phonemes, stress and spelling), and
each sung note-on's `syllable` is an index into them. Playback needs no dictionary.

- `alignment.ts` lines syllables up with notes and says what's wrong when they don't fit.
- `singing.ts` renders one syllable on one note. The vowel holds for whatever the
  consonants leave, and consonants take at most 40% of the note. Pitch follows the
  note and its bends, and the held sound is levelled so every vowel is as loud.
- The looper gives each sung note its length at the tempo playing, and the syllables
  it runs on from and into, so their sounds bend towards each other. `singer.ts`
  plays the result and keeps it for the next time round.

The recognizer check above covers speech only. Held vowels and high notes make sung
words harder to make out.

## Data and limitations

The browser loads [cmu-pronouncing-dictionary 3.0.0](https://www.npmjs.com/package/cmu-pronouncing-dictionary)
on demand. It bundles Carnegie Mellon University's CMUdict. See the
[CMU and package license notices](../static/cmudict-license.txt).
The module request contains no lyrics. Conversion needs no remote speech service.

Lookup uses the first pronunciation without inferring meaning from context.
Unlisted words use approximate English spelling rules and first-vowel stress.
Names and non-English words can need overrides. The fallback strips diacritics,
handles Latin letters, and supplies AH1 when it cannot find a vowel.

## Vocoder

Open **Voice**, raise **Vocoder mix**, type a phrase and press **Speak**.
Hold keyboard notes to choose the chord. With no keys down, Speak supplies
a demo chord. The preview text stays local. Use the piano roll's **Sing**
action to save words with a pad. Place additional long notes under the
syllables to carry the same words on a chord. Try **Circuit Check** in the
loop browser or apply **Circuit Singer** to a pad with lyrics.

The carrier is the sound from the synth's oscillators, envelope and filter.
Bright saws and harmonically rich wavetables work well. A sine may have too
few overtones for clear vowels. The original voice is the dry signal.
Attack and release control the 17 speech envelopes in milliseconds.
Unvoiced consonants blend high frequencies from speech back into the result.
Each pad sums its carrier notes before analysis and sends the result to its
own effects. Instrumental pads and ordinary keyboard play remain unchanged.
