import { findClosestNote, tuningStatusOf, type NoteInfo } from "@/utils/note-utils"

export interface StringNote {
  /** Always a natural, so it reads the same with sharps or flats. */
  note: string
  semitonesFromA4: number
}

export const INSTRUMENTS = {
  /** The chromatic tuner, with the reference note itself to tune to by ear. */
  any: { label: "Any note", title: "Chromatic tuner", strings: [{ note: "A4", semitonesFromA4: 0 }] },
  guitar: {
    label: "Guitar",
    title: "Guitar tuner",
    strings: [
      { note: "E2", semitonesFromA4: -29 },
      { note: "A2", semitonesFromA4: -24 },
      { note: "D3", semitonesFromA4: -19 },
      { note: "G3", semitonesFromA4: -14 },
      { note: "B3", semitonesFromA4: -10 },
      { note: "E4", semitonesFromA4: -5 },
    ],
  },
  bass: {
    label: "Bass",
    title: "Bass tuner",
    strings: [
      { note: "E1", semitonesFromA4: -41 },
      { note: "A1", semitonesFromA4: -36 },
      { note: "D2", semitonesFromA4: -31 },
      { note: "G2", semitonesFromA4: -26 },
    ],
  },
} as const satisfies Record<string, { label: string; title: string; strings: readonly StringNote[] }>

export type InstrumentId = keyof typeof INSTRUMENTS
export const INSTRUMENT_IDS = Object.keys(INSTRUMENTS) as InstrumentId[]

export const stringFrequency = ({ semitonesFromA4 }: StringNote, referenceFreq: number): number =>
  referenceFreq * 2 ** (semitonesFromA4 / 12)

/**
 * How far from a string a note can be and still be read as that string gone
 * out of tune, in cents. Neighbouring strings are 400 or 500 apart, so this
 * covers everything between them; further out it is some other note. It ends
 * halfway between two semitones, so a note in tune is never on the edge.
 */
const STRING_REACH_CENTS = 350

/**
 * How much nearer another string has to be to take over from the one on the
 * readout, in cents. A3 is exactly halfway between the G and B strings, and
 * the cent or two a plucked string drifts would flip the arrow back and forth.
 */
const STRING_SWITCH_CENTS = 30

/**
 * What to read a pitch against: with an instrument chosen the nearest of its
 * strings, so a low E gone two semitones flat reads "E, tune up" rather than a
 * D in tune, and otherwise the nearest note.
 *
 * @param current the note on the readout, such as "G3"
 */
export const findTarget = (
  frequency: number,
  referenceFreq: number,
  useFlats: boolean,
  instrument: InstrumentId,
  current?: string,
): NoteInfo => {
  const closest = findClosestNote(frequency, referenceFreq, useFlats)
  if (instrument === "any") return closest

  const centsFrom = (string: StringNote) => 1200 * Math.log2(frequency / stringFrequency(string, referenceFreq))
  const distance = (string: StringNote) =>
    Math.abs(centsFrom(string)) - (string.note === current ? STRING_SWITCH_CENTS : 0)
  const nearest = INSTRUMENTS[instrument].strings.reduce<StringNote>(
    (best, string) => (distance(string) < distance(best) ? string : best),
    INSTRUMENTS[instrument].strings[0],
  )
  if (distance(nearest) > STRING_REACH_CENTS) return closest

  const target = findClosestNote(stringFrequency(nearest, referenceFreq), referenceFreq, useFlats)
  const cents = Math.round(centsFrom(nearest))
  return { ...target, frequency, cents, tuningStatus: tuningStatusOf(cents) }
}
