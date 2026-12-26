// Stressed vowels use CMU's ARPAbet notation at the dictionary/override boundary.
export const VOWELS = [
  'AA',
  'AE',
  'AH',
  'AO',
  'AW',
  'AY',
  'EH',
  'ER',
  'EY',
  'IH',
  'IY',
  'OW',
  'OY',
  'UH',
  'UW'
] as const
export const CONSONANTS = [
  'B',
  'CH',
  'D',
  'DH',
  'F',
  'G',
  'HH',
  'JH',
  'K',
  'L',
  'M',
  'N',
  'NG',
  'P',
  'R',
  'S',
  'SH',
  'T',
  'TH',
  'V',
  'W',
  'Y',
  'Z',
  'ZH'
] as const
export type LyricToken = Span &
  (
    | { kind: 'pause'; length: 'long' | 'short' }
    | { kind: 'word'; source: 'dictionary' | 'fallback' | 'override'; syllables: Syllable[] }
  )
export type Phoneme = (typeof CONSONANTS)[number] | (typeof VOWELS)[number]

export interface Syllable {
  phonemes: Phoneme[]
  stress: 0 | 1 | 2
}

// UTF-16 offsets into the original text, end exclusive (same as textarea selections).
interface Span {
  end: number
  start: number
  text: string
}

const vowels: ReadonlySet<string> = new Set(VOWELS)
const consonants: ReadonlySet<string> = new Set(CONSONANTS)
// Prefer the longest plausible English onset between two vowel nuclei.
const clusters = new Set([
  'B L',
  'B R',
  'D R',
  'D W',
  'F L',
  'F R',
  'F Y',
  'G L',
  'G R',
  'G Y',
  'HH Y',
  'K L',
  'K R',
  'K W',
  'K Y',
  'M Y',
  'P L',
  'P R',
  'P Y',
  'SH R',
  'S K',
  'S K R',
  'S K W',
  'S L',
  'S M',
  'S N',
  'S P',
  'S P L',
  'S P R',
  'S T',
  'S T R',
  'S W',
  'TH R',
  'T R',
  'T W',
  'V Y'
])

// A pronunciation in CMU's notation as syllables.
export function syllabify(input: string): Syllable[] {
  const result: Syllable[] = []
  let pending: Phoneme[] = []
  for (const token of input.trim().toUpperCase().split(/\s+/)) {
    if (consonants.has(token)) {
      pending.push(token as Phoneme)
      continue
    }
    const symbol = token.slice(0, -1)
    const stress = token.at(-1)
    if (!vowels.has(symbol) || !(stress === '0' || stress === '1' || stress === '2'))
      throw new RangeError('Invalid pronunciation token: ' + token)
    const previous = result.at(-1)
    if (previous && pending.length) {
      const size = onsetLength(pending)
      const boundary = pending.length - size
      previous.phonemes = previous.phonemes.concat(pending.slice(0, boundary))
      pending = pending.slice(boundary)
    }
    result.push({
      phonemes: [...pending, symbol as Phoneme],
      stress: stress === '1' ? 1 : stress === '2' ? 2 : 0
    })
    pending = []
  }
  const last = result.at(-1)
  // CMU also contains consonant-only interjections such as "shh".
  if (last) last.phonemes = last.phonemes.concat(pending)
  else result.push({ phonemes: pending, stress: 0 })
  return result
}

function onsetLength(phones: Phoneme[]): number {
  for (const n of [3, 2])
    if (phones.length >= n && clusters.has(phones.slice(-n).join(' '))) return n
  return phones.at(-1) === 'NG' ? 0 : 1
}

const spelling: Record<string, string> = {
  a: 'AE',
  ai: 'EY',
  ar: 'AA R',
  ay: 'EY',
  b: 'B',
  c: 'K',
  ch: 'CH',
  ck: 'K',
  d: 'D',
  e: 'EH',
  ea: 'IY',
  ee: 'IY',
  er: 'ER',
  f: 'F',
  g: 'G',
  h: 'HH',
  i: 'IH',
  j: 'JH',
  k: 'K',
  l: 'L',
  m: 'M',
  n: 'N',
  ng: 'NG',
  o: 'AA',
  oa: 'OW',
  oi: 'OY',
  oo: 'UW',
  or: 'AO R',
  ou: 'AW',
  ow: 'AW',
  oy: 'OY',
  p: 'P',
  ph: 'F',
  q: 'K',
  qu: 'K W',
  r: 'R',
  s: 'S',
  sh: 'SH',
  t: 'T',
  th: 'TH',
  u: 'AH',
  v: 'V',
  w: 'W',
  wh: 'W',
  x: 'K S',
  y: 'IY',
  z: 'Z'
}

function guess(word: string): string {
  const letters = word.replace(/[^a-z]/g, '')
  const phones: string[] = []
  let stressed = false
  for (let i = 0; i < letters.length; i++) {
    const pair = letters.slice(i, i + 2)
    const letter = letters.charAt(i)
    const both = pair.length === 2 ? spelling[pair] : undefined
    let sound = both ?? spelling[letter]
    if (both) i++
    else if (letter === 'y' && /[aeiou]/.test(letters.charAt(i + 1))) sound = 'Y'
    else if (letter === 'c' && /[eiy]/.test(letters.charAt(i + 1))) sound = 'S'
    else if (letter === 'e' && stressed && i === letters.length - 1) continue
    else if (letter === letters[i - 1] && !/[aeiou]/.test(letter)) continue
    for (const phone of sound?.split(' ') ?? []) {
      if (vowels.has(phone)) {
        phones.push(phone + (stressed ? '0' : '1'))
        stressed = true
      } else phones.push(phone)
    }
  }
  // Give an otherwise unsingable invented spelling a vowel.
  if (!stressed) phones.push('AH1')
  return phones.join(' ')
}

const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

// Load CMU only when a lyrics consumer asks for it. No text leaves the browser.
export async function convertLyrics(
  text: string,
  overrides: ReadonlyMap<number, string> = new Map()
): Promise<LyricToken[]> {
  const tokens: LyricToken[] = []
  let dictionary: Readonly<Record<string, string>> | undefined
  const matches = text.matchAll(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|[0-9]|[.,!?;:…—–\r\n]+/gu)
  for (const match of matches) {
    const raw = match[0]
    const span = { end: match.index + raw.length, start: match.index, text: raw }
    if (!/[\p{L}\p{M}0-9]/u.test(raw)) {
      tokens.push({ ...span, kind: 'pause', length: /[.!?…\r\n]/.test(raw) ? 'long' : 'short' })
      continue
    }
    const manual = overrides.get(span.start)
    if (manual !== undefined) {
      tokens.push({ ...span, kind: 'word', source: 'override', syllables: syllabify(manual) })
      continue
    }
    const word =
      digits[Number(raw)] ??
      raw.normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('’', "'").toLowerCase()
    dictionary ??= (await import('cmu-pronouncing-dictionary')).dictionary
    const entry = Object.hasOwn(dictionary, word) ? dictionary[word]?.split('#', 1)[0] : undefined
    tokens.push({
      ...span,
      kind: 'word',
      source: entry ? 'dictionary' : 'fallback',
      syllables: syllabify(entry ?? guess(word))
    })
  }
  return tokens
}
