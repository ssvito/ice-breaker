import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnemy } from '../src/enemy.ts';
import { healthBarFill } from '../src/render.ts';

test('an enemy nobody has shot has no health bar', () => {
  // The bar answers "is this one going to make it", and that question starts with the
  // first hit. A full bar under every enemy of a fresh wave is a wall that says nothing.
  assert.equal(healthBarFill(createEnemy('trojan'), 16), null);
});

test('a hurt enemy shows its share of the bar', () => {
  const trojan = createEnemy('trojan');
  trojan.hp = trojan.maxHp / 2;
  assert.equal(healthBarFill(trojan, 16), 8);
});

test('anything still alive shows at least one pixel', () => {
  // Rounded up: a bar that reads empty under an enemy that is still walking lies about
  // the one fact it carries. A Zero-Day on its last point is the case that would.
  const zeroDay = createEnemy('zeroDay');
  zeroDay.hp = 1;
  assert.equal(healthBarFill(zeroDay, 24), 1);
});

test('a dead or departed enemy draws no bar', () => {
  const worm = createEnemy('worm');
  worm.hp = 0;
  assert.equal(healthBarFill(worm, 16), null);
  const gone = createEnemy('worm');
  gone.hp = 1;
  gone.removed = true;
  assert.equal(healthBarFill(gone, 16), null);
});
