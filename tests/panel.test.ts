import test from 'node:test';
import assert from 'node:assert/strict';
import { waveQuestion } from '../src/panel.ts';
import { ENEMY_KINDS, enemyTraits } from '../src/enemy.ts';
import { waves } from '../src/wave.ts';

test('a wave of plain kinds asks nothing, so the line stays off', () => {
  assert.equal(waveQuestion([{ kind: 'worm' }, { kind: 'packetSniffer' }]), '');
});

test('the preview names the answer, not only the kind', () => {
  assert.equal(waveQuestion([{ kind: 'rootkit' }]), 'ROOTKIT: NEEDS IDS');
  assert.equal(waveQuestion([{ kind: 'zeroDay' }]), 'ZERO-DAY: NOT AES');
  assert.equal(waveQuestion([{ kind: 'worm' }, { kind: 'packer' }, { kind: 'beacon' }]), 'PACKER: BIG HITS · BEACON: NO SLOW');
});

test('every kind with a trait asks a question', () => {
  // A trait added to `enemy.ts` without a line in `TRAIT_QUESTIONS` would be a kind the
  // preview introduces in silence - the exact thing this step exists to stop.
  for (const kind of ENEMY_KINDS) {
    if (Object.keys(enemyTraits(kind)).length === 0) continue;
    assert.notEqual(waveQuestion([{ kind }]), '', `${kind} has a trait and asks nothing`);
  }
});

test('the line fits the console on the busiest wave in the curve', () => {
  // The console is two columns of about 118px on a phone; a line that wraps to three is
  // a line that pushes the CALL button off the bottom. Fifty characters is two lines.
  for (const wave of waves) {
    const kinds = [...new Set(wave.groups.map((group) => group.enemyKind))];
    const line = waveQuestion(kinds.map((kind) => ({ kind })));
    assert.ok(line.length <= 50, `"${line}" is ${line.length} characters`);
  }
});
