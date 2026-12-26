# English lyric pronunciation

`src/lib/vocals/lyrics.ts` turns text into an ordered sequence for the speech
and singing engines. It does not play audio. Call it on an edit or before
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

## Data and limitations

The browser loads [cmu-pronouncing-dictionary 3.0.0](https://www.npmjs.com/package/cmu-pronouncing-dictionary)
on demand. It bundles Carnegie Mellon University's CMUdict. See the
[CMU and package license notices](../static/cmudict-license.txt).
The module request contains no lyrics. Conversion needs no remote speech service.

Lookup uses the first pronunciation without inferring meaning from context.
Unlisted words use approximate English spelling rules and first-vowel stress.
Names and non-English words can need overrides. The fallback strips diacritics,
handles Latin letters, and supplies AH1 when it cannot find a vowel.
