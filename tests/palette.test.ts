import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE } from '../src/sprite-data.ts';
import { HEALTH_BAR_FILL, palette } from '../src/render.ts';

/**
 * The palette under colour blindness, measured rather than argued.
 *
 * v1.10 was going to substitute the palette on the premise that green and magenta are
 * close to the worst pair for the most common colour blindness. Simulated, they are
 * not: under deuteranopia green turns a yellowish beige and magenta a greyish blue, and
 * the pair stays about as far apart as pure red and pure green do for normal vision.
 * What this gates is that it stays true for the pairs that carry meaning.
 *
 * Machado, Oliveira and Fernandes (2009) at full severity, distance in OKLab. Deutan and
 * protan only: together they are nearly all colour blindness, and tritan is rare enough
 * that gating it would forbid green on the cyan trace, which reads fine for everyone else.
 */
const DEUTAN = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
const PROTAN = [
  [0.152286, 1.052583, -0.204868],
  [0.114503, 0.786281, 0.099216],
  [-0.003882, -0.048116, 1.051998],
];

function linear(hex: string): number[] {
  return [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

function simulate(rgb: number[], m: number[][]): number[] {
  return m.map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])));
}

function oklab([r, g, b]: number[]): number[] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function distance(a: string, b: string, m: number[][]): number {
  const [x, y] = [a, b].map((hex) => oklab(simulate(linear(hex), m)));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Well clear of "barely different" (about 0.02) and of the one pair that does collide. */
const MIN_DISTANCE = 0.1;

const green = PALETTE.g as string;
const magenta = PALETTE.m as string;
const amber = PALETTE.a as string;

/**
 * Pairs whose difference *is* the message. Green against amber is deliberately absent:
 * under deutan and protan they become the same yellow (0.05 and 0.03), and that is
 * acceptable only because they never carry meaning by colour alone - the wave number and
 * the Cycles count are labelled, and on the board a health bar is a bar and a bounty is a
 * number. A future use that leans on green-versus-amber alone belongs in this list, and
 * will fail it.
 */
const PAIRS: [name: string, a: string, b: string][] = [
  ['secured green against breached magenta', green, magenta],
  ['the core against the trace it sits on', magenta, palette.traceInactive],
  ['a health bar against the trace under it', HEALTH_BAR_FILL, palette.traceInactive],
  ['a bounty against the trace under it', amber, palette.traceInactive],
];

for (const [name, a, b] of PAIRS) {
  test(`colour blindness keeps ${name} apart`, () => {
    for (const [kind, m] of [['deutan', DEUTAN], ['protan', PROTAN]] as const) {
      const d = distance(a, b, m);
      assert.ok(d >= MIN_DISTANCE, `${name}: ${d.toFixed(3)} under ${kind}`);
    }
  });
}
