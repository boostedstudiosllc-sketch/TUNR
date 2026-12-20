// Shared set-up for the property tests in test/properties/*.property.test.js.
//
// Each file there turns a bug TUNR has fixed into a rule that must hold for
// any input (docs/BUG_INVENTORY.md lists which bug each one covers). The
// inputs are random but repeatable: the seed is fixed, so a failure shows
// the same counterexample every run. To explore further, run one file with
// another seed:  FC_SEED=123 FC_RUNS=5000 node --test test/properties/links.property.test.js
//
// This file has no tests itself (npm test only runs *.test.js).
import * as fc from "fast-check";

export const SEED = Number(process.env.FC_SEED) || 20261220;
export const RUNS = Number(process.env.FC_RUNS) || 0;

fc.configureGlobal({ seed: SEED, ...(RUNS ? { numRuns: RUNS } : {}) });

// fc.assert with the shared seed and a per-test default number of runs.
// fast-check 5's assert always returns a promise: always `await check(...)`,
// or a failure turns up after the test has already passed.
// `examples`: counterexamples found before, always tried first.
export const check = (property, numRuns = 300, examples = []) => fc.assert(property, { ...(RUNS ? {} : { numRuns }), examples });
export const checkAsync = (property, numRuns = 100) => fc.assert(property, RUNS ? {} : { numRuns });

// A string made of pieces that tend to break parsers: the tokens given plus
// short random text, in any order.
export const pieces = (tokens, { maxPieces = 8, junk = true } = {}) =>
  fc
    .array(junk ? fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...tokens) }, { weight: 1, arbitrary: fc.string({ maxLength: 4 }) }) : fc.constantFrom(...tokens), {
      maxLength: maxPieces,
    })
    .map((a) => a.join(""));

// Characters worth trying anywhere text goes: markup, quotes, $ patterns,
// look-alike dashes and spaces, control characters, emoji.
export const NASTY = ["<", ">", '"', "'", "&", "\\", "$'", "$`", "$&", "$1", "$$", "\u2013", "\u2011", "\u00a0", "\t", "\n", "\u0000", "\u200b", "🚗", "é"];

// Any instant from 2020 to 2035 (DST changes included).
export const instant = fc.date({ min: new Date("2020-01-01T00:00:00Z"), max: new Date("2035-12-31T23:59:59Z"), noInvalidDate: true });

export const uuid = fc.uuid();

export { fc };
