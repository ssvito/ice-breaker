import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnemy } from '../src/enemy.ts';
import { healthBarFill, towerSprite } from '../src/render.ts';
import { MAX_TIER, TOWER_KINDS } from '../src/tower.ts';
import { SPRITE_DEFS } from '../src/sprite-data.ts';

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

test('every tower has a sprite at every tier it can reach', () => {
  // `towerSprite` builds the name from kind and tier and casts it, so a tier added to
  // `TOWER_DEFS` without art would compile clean and throw on the board the moment
  // somebody bought it.
  for (const kind of TOWER_KINDS) {
    for (let tier = 1; tier <= MAX_TIER; tier++) {
      const name = towerSprite({ kind, tier });
      assert.ok(SPRITE_DEFS[name], `${kind} tier ${tier} has no sprite "${name}"`);
    }
  }
});

test('a tier sprite is the same size as the tower it upgrades', () => {
  // Tier is added detail on the same silhouette, so the footprint must not move: a
  // tower that grew when upgraded would change what the range circle is centred on.
  for (const kind of TOWER_KINDS) {
    const base = SPRITE_DEFS[kind];
    for (let tier = 2; tier <= MAX_TIER; tier++) {
      const def = SPRITE_DEFS[towerSprite({ kind, tier })];
      assert.equal(def.w, base.w, `${kind} tier ${tier} width`);
      assert.equal(def.h, base.h, `${kind} tier ${tier} height`);
      assert.equal(def.frames.length, base.frames.length, `${kind} tier ${tier} frames`);
    }
  }
});
