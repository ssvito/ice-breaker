import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState, stepGame, TICK_MS } from '../src/game.ts';
import { createEnemy } from '../src/enemy.ts';
import type { EnemyKind } from '../src/enemy.ts';
import { createProjectile } from '../src/projectile.ts';
import { positionAlongPath, level1 } from '../src/map.ts';
import { FLOATER_LIFETIME_MS } from '../src/effects.ts';

/** A board with one enemy on it and one projectile already touching it. */
function hitOnce(kind: EnemyKind, damage: number, hp?: number) {
  const state = createGameState(level1);
  const enemy = createEnemy(kind);
  enemy.distance = 3;
  if (hp !== undefined) enemy.hp = hp;
  state.enemies.push(enemy);
  const at = positionAlongPath(level1.waypoints, enemy.distance);
  state.projectiles.push(createProjectile(at, enemy, damage));
  stepGame(state, TICK_MS);
  return { state, enemy };
}

test('a hit that takes HP lights the enemy it lands on', () => {
  const { enemy } = hitOnce('trojan', 1);
  assert.ok(enemy.hp < enemy.maxHp);
  assert.ok(enemy.hitFlashMs > 0);
});

test('a hit the armor erases does not flash', () => {
  // A PACKER against a tier-1 Firewall: the absence of the flash is the board saying
  // "that did nothing", which is the whole question the kind asks.
  const { enemy } = hitOnce('packer', 1);
  assert.equal(enemy.hp, enemy.maxHp);
  assert.equal(enemy.hitFlashMs, 0);
});

test('the flash runs out on its own', () => {
  const { state, enemy } = hitOnce('trojan', 1);
  for (let i = 0; i < 20; i++) stepGame(state, TICK_MS);
  assert.equal(enemy.hitFlashMs, 0);
});

test('a kill floats its own bounty, and the float expires', () => {
  const { state, enemy } = hitOnce('trojan', 1, 1);
  assert.ok(enemy.removed);
  assert.equal(state.floaters.length, 1);
  assert.equal(state.floaters[0].amount, enemy.reward);
  for (let t = 0; t <= FLOATER_LIFETIME_MS; t += TICK_MS) stepGame(state, TICK_MS);
  assert.equal(state.floaters.length, 0);
});

test('a hit that does not kill floats nothing', () => {
  const { state } = hitOnce('trojan', 1);
  assert.equal(state.floaters.length, 0);
});
