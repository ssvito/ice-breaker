import { isHidden } from './enemy.ts';
import type { Enemy } from './enemy.ts';
import type { GridPos, LevelData } from './map.ts';
import { positionAlongPath, directionAlongPath, rasterizePath } from './map.ts';
import type { Tower, TowerKind } from './tower.ts';
import type { Projectile } from './projectile.ts';
import { FLOATER_LIFETIME_MS, particleAlpha } from './effects.ts';
import type { CycleFloater, GlitchParticle } from './effects.ts';
import { VIRTUAL_TILE, displayedSize } from './canvas.ts';
import type { Viewport } from './canvas.ts';
import { drawSprite, spriteSize } from './sprites.ts';
import type { SpriteName } from './sprites.ts';

export const palette = {
  background: '#0a0e14',
  gridLine: 'rgba(255, 255, 255, 0.05)',
  traceInactive: '#22e1ff',
  traceFill: '#0f3a44', // dim channel behind entities so bright sprites still read
  placeValid: 'rgba(57, 255, 136, 0.35)',
  placeInvalid: 'rgba(255, 47, 88, 0.35)',
  selection: '#e8f9ff',
} as const;

const TOWER_RING: Record<TowerKind, string> = {
  firewallNode: '#eaffff',
  aesTurret: '#ff90a8',
  idsScanner: '#7dffe8',
  honeypot: '#ffe27d',
};

const ANIM_FRAME_MS = 220;
/** How much of a stealthed enemy is left on screen while no Scanner is covering it. */
const HIDDEN_ALPHA = 0.3;

/** Grid cell -> center point in virtual pixels. */
function tileCenter(gx: number, gy: number): { x: number; y: number } {
  return { x: (gx + 0.5) * VIRTUAL_TILE, y: (gy + 0.5) * VIRTUAL_TILE };
}

/**
 * Renders the static board (background, grid, trace, spawn port, core) into an
 * offscreen canvas once. Blit it each frame instead of redrawing. Requires the
 * sprite atlas to be baked first (spawn/core are sprites).
 */
export function prerenderBoard(level: LevelData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = level.cols * VIRTUAL_TILE;
  canvas.height = level.rows * VIRTUAL_TILE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for board');
  ctx.imageSmoothingEnabled = false;

  const width = canvas.width;
  const height = canvas.height;

  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = palette.gridLine;
  for (let x = 0; x <= level.cols; x++) ctx.fillRect(x * VIRTUAL_TILE, 0, 1, height);
  for (let y = 0; y <= level.rows; y++) ctx.fillRect(0, y * VIRTUAL_TILE, width, 1);

  const pathTiles = rasterizePath(level.waypoints);
  const pathSet = new Set(pathTiles.map((t) => `${t.x},${t.y}`));

  ctx.fillStyle = palette.traceFill;
  for (const tile of pathTiles) {
    ctx.fillRect(tile.x * VIRTUAL_TILE, tile.y * VIRTUAL_TILE, VIRTUAL_TILE, VIRTUAL_TILE);
  }

  // Rail only the edges a tile doesn't share with another path tile, so the
  // bright trace border follows the path (and turns corners) instead of banding
  // every tile top-and-bottom.
  ctx.fillStyle = palette.traceInactive;
  for (const tile of pathTiles) {
    const px = tile.x * VIRTUAL_TILE;
    const py = tile.y * VIRTUAL_TILE;
    if (!pathSet.has(`${tile.x},${tile.y - 1}`)) ctx.fillRect(px, py, VIRTUAL_TILE, 1);
    if (!pathSet.has(`${tile.x},${tile.y + 1}`)) ctx.fillRect(px, py + VIRTUAL_TILE - 1, VIRTUAL_TILE, 1);
    if (!pathSet.has(`${tile.x - 1},${tile.y}`)) ctx.fillRect(px, py, 1, VIRTUAL_TILE);
    if (!pathSet.has(`${tile.x + 1},${tile.y}`)) ctx.fillRect(px + VIRTUAL_TILE - 1, py, 1, VIRTUAL_TILE);
  }

  const spawn = level.waypoints[0];
  const core = level.waypoints[level.waypoints.length - 1];
  const spawnC = tileCenter(spawn.x, spawn.y);
  const coreC = tileCenter(core.x, core.y);
  drawSprite(ctx, 'spawnPort', 0, spawnC.x, spawnC.y);
  // Keep the oversized core sprite from clipping off the right board edge.
  drawSprite(ctx, 'core', 0, Math.min(coreC.x, width - spriteSize('core').w / 2), coreC.y);

  return canvas;
}

export function drawTowers(ctx: CanvasRenderingContext2D, towers: Tower[], timeMs: number): void {
  for (const tower of towers) {
    const { x: cx, y: cy } = tileCenter(tower.x, tower.y);
    const name = tower.kind as SpriteName;

    ctx.globalAlpha = tower.overclock?.state === 'overheated' ? 0.4 : 1;
    drawSprite(ctx, name, tower.flashMs > 0 ? 1 : 0, cx, cy);
    ctx.globalAlpha = 1;

    if (tower.kind === 'idsScanner') {
      const radius = spriteSize(name).w / 2 - 2;
      const angle = (timeMs / 1000) * 2.2;
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#7dffe8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (tower.overclock?.state === 'boosted') {
      const { w, h } = spriteSize(name);
      ctx.strokeStyle = '#fff9b0';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(cx - w / 2) - 1, Math.round(cy - h / 2) - 1, w + 2, h + 2);
    }

    // Tier tell is procedural for now: pips along the tile's bottom edge. Tier
    // sprites would mean three variants per tower, which is its own milestone.
    if (tower.tier > 1) {
      const pips = tower.tier - 1;
      const width = pips * 3 - 1;
      const py = tower.y * VIRTUAL_TILE + VIRTUAL_TILE - 3;
      const px = Math.round(cx - width / 2);
      // Dark backing so the pips read over the sprite they sit on - the AES
      // Turret is 30px in a 32px tile and leaves them nowhere clear to land.
      ctx.fillStyle = palette.background;
      ctx.fillRect(px - 1, py - 1, width + 2, 4);
      ctx.fillStyle = TOWER_RING[tower.kind];
      for (let i = 0; i < pips; i++) {
        ctx.fillRect(px + i * 3, py, 2, 2);
      }
    }

    if (tower.slowMultiplier !== undefined) {
      ctx.strokeStyle = TOWER_RING[tower.kind];
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(cx, cy, tower.range * VIRTUAL_TILE, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

/**
 * Corner brackets around a box. Brackets rather than a full outline so the thing
 * being marked keeps its own silhouette instead of being boxed in by a border one
 * pixel off it.
 */
function drawBrackets(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  right: number,
  bottom: number,
): void {
  const arm = Math.max(3, Math.min(6, Math.round((right - left) / 4)));

  ctx.fillStyle = palette.selection;
  for (const [px, py, dx, dy] of [
    [left, top, 1, 1],
    [right, top, -1, 1],
    [left, bottom, 1, -1],
    [right, bottom, -1, -1],
  ] as const) {
    ctx.fillRect(dx > 0 ? px : px - arm + 1, py, arm, 1);
    ctx.fillRect(px, dy > 0 ? py : py - arm + 1, 1, arm);
  }
}

/** Marks the selected tower: brackets on its tile plus its range circle. */
export function drawTowerSelection(ctx: CanvasRenderingContext2D, tower: Tower): void {
  const { x: cx, y: cy } = tileCenter(tower.x, tower.y);

  ctx.strokeStyle = TOWER_RING[tower.kind];
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy, tower.range * VIRTUAL_TILE, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const left = tower.x * VIRTUAL_TILE;
  const top = tower.y * VIRTUAL_TILE;
  drawBrackets(ctx, left, top, left + VIRTUAL_TILE - 1, top + VIRTUAL_TILE - 1);
}

/**
 * Marks the selected enemy. The box is square at the sprite's larger side: enemies
 * rotate in 90-degree steps, so a 16x8 Worm is 8x16 going up, and a square box is
 * the one that fits either way without recomputing per frame.
 */
export function drawEnemySelection(
  ctx: CanvasRenderingContext2D,
  enemy: Enemy,
  waypoints: GridPos[],
): void {
  const pos = positionAlongPath(waypoints, enemy.distance);
  const { w, h } = spriteSize(enemy.kind as SpriteName);
  const half = Math.max(w, h) / 2 + 2;
  const cx = Math.round(pos.x * VIRTUAL_TILE);
  const cy = Math.round(pos.y * VIRTUAL_TILE);
  drawBrackets(ctx, cx - half, cy - half, cx + half, cy + half);
}

/**
 * Half-extent of an enemy's sprite in grid units, for hit-testing a tap. Floored at
 * a third of a tile: a Packet Sniffer is 10x6 virtual pixels and would otherwise be
 * a target no thumb can hit.
 */
export function enemyHitRadius(enemy: Enemy): number {
  const { w, h } = spriteSize(enemy.kind as SpriteName);
  return Math.max(Math.max(w, h) / 2 / VIRTUAL_TILE, 0.34);
}

export function drawEnemies(
  ctx: CanvasRenderingContext2D,
  enemies: Enemy[],
  waypoints: GridPos[],
  timeMs: number,
): void {
  const frame = Math.floor(timeMs / ANIM_FRAME_MS) % 2;
  for (const enemy of enemies) {
    const pos = positionAlongPath(waypoints, enemy.distance);
    const dir = directionAlongPath(waypoints, enemy.distance);
    const orientation = Math.atan2(dir.y, dir.x);
    // Ghosted, not hidden. The player has to be able to see what their towers cannot,
    // or the rule is learned by losing core HP to something that was never on screen.
    // Alpha rather than a second sprite: it dims what is drawn without moving a pixel
    // off its integer position, so the art stays as crisp as everything around it.
    const ghost = isHidden(enemy);
    if (ghost) ctx.globalAlpha = HIDDEN_ALPHA;
    drawSprite(ctx, enemy.kind as SpriteName, frame, pos.x * VIRTUAL_TILE, pos.y * VIRTUAL_TILE, orientation);
    if (enemy.hitFlashMs > 0) {
      // The same sprite again, added onto itself: every lit pixel brightens and nothing
      // outside the silhouette changes, so the flash is the enemy's own shape rather
      // than a box around it - and costs no second set of sprites.
      ctx.globalCompositeOperation = 'lighter';
      drawSprite(ctx, enemy.kind as SpriteName, frame, pos.x * VIRTUAL_TILE, pos.y * VIRTUAL_TILE, orientation);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (ghost) ctx.globalAlpha = 1;
  }

  // A second pass rather than inside the first, so a bar is never painted over by the
  // sprite of the enemy walking behind it: on a busy trace the bars are the reading,
  // and the sprites are only where to look.
  for (const enemy of enemies) drawHealthBar(ctx, enemy, waypoints);
}

/** Thickness of the health bar's fill, in virtual pixels. */
const HEALTH_BAR_HEIGHT = 2;
/** Floor on a bar's width: a Packet Sniffer is 10 pixels long and its bar still has to read. */
const HEALTH_BAR_MIN_WIDTH = 10;
/** Gap between the bottom of an enemy's square bounding box and its bar. */
const HEALTH_BAR_GAP = 3;
const HEALTH_BAR_FILL = '#39ff88';
const HEALTH_BAR_BACK = 'rgba(10, 14, 20, 0.85)';

/**
 * Filled pixels of an enemy's health bar out of `width`, or `null` for no bar at all.
 *
 * **No bar until the first hit.** A wave walking in at full health is the normal state
 * of the board, and drawing a full bar under every one of them is a wall of identical
 * lines that says nothing - the bar exists to answer "is this one going to make it", and
 * that question only starts once something has shot at it.
 *
 * Rounded **up**, so anything still alive shows at least one pixel. A bar that reads
 * empty under an enemy that is still walking is a bar lying about the one fact it
 * carries.
 */
export function healthBarFill(enemy: Enemy, width: number): number | null {
  if (enemy.removed || enemy.hp >= enemy.maxHp || enemy.hp <= 0) return null;
  return Math.ceil((width * enemy.hp) / enemy.maxHp);
}

/**
 * Under the enemy and square to the board, whatever way the sprite is facing: the
 * width is the sprite's *larger* side - the same reason the selection box is square -
 * so a Worm turning a corner does not change the length of its own bar mid-reading.
 * Ghosted with the sprite, so a stealthed enemy does not announce itself by its bar.
 */
function drawHealthBar(ctx: CanvasRenderingContext2D, enemy: Enemy, waypoints: GridPos[]): void {
  const { w, h } = spriteSize(enemy.kind as SpriteName);
  const side = Math.max(w, h);
  const width = Math.max(side, HEALTH_BAR_MIN_WIDTH);
  const fill = healthBarFill(enemy, width);
  if (fill === null) return;

  const pos = positionAlongPath(waypoints, enemy.distance);
  const left = Math.round(pos.x * VIRTUAL_TILE - width / 2);
  const top = Math.round(pos.y * VIRTUAL_TILE + side / 2 + HEALTH_BAR_GAP);

  const ghost = isHidden(enemy);
  if (ghost) ctx.globalAlpha = HIDDEN_ALPHA;
  // One pixel of dark backing on every side, so the bar reads over the cyan trace and
  // over whatever sprite it lands on, and the empty part still says how long it was.
  ctx.fillStyle = HEALTH_BAR_BACK;
  ctx.fillRect(left - 1, top - 1, width + 2, HEALTH_BAR_HEIGHT + 2);
  ctx.fillStyle = HEALTH_BAR_FILL;
  ctx.fillRect(left, top, fill, HEALTH_BAR_HEIGHT);
  if (ghost) ctx.globalAlpha = 1;
}

/**
 * How long each chevron holds the light before it passes to the other. Faster than the
 * 700ms the blink it replaced ran at, and that is the point rather than a side effect:
 * a symbol going dark needs to be slow or it reads as a fault, while a light travelling
 * along an arrow needs to be quick or it reads as two separate blinks instead of one
 * movement. Near a turn indicator's rate, which is the thing everyone has already
 * learned to read as "this way".
 */
const CALL_CHASE_MS = 380;
/** Distance from the port's center to the ring of countdown pips, in virtual pixels. */
const PIP_RADIUS = 14;
const PIP_SLOTS = 12;

/**
 * The spawn port as a control. The port itself is painted once into the prerendered
 * board and never moves; everything here is drawn over it, and everything here only ever
 * **adds** pixels, which is what lets the two halves live in different layers.
 *
 * Two things are drawn. **The clock**: one pip per whole second left before the wave
 * arrives, which is the same number the console prints as `IN 8s` and the same number
 * the early call pays out, because all three are `Math.ceil(ms / 1000)`. Three readings
 * of one countdown that cannot disagree, which is the rule `earlyCallBonus` set when it
 * chose to round up. **The chevrons**, with the light marching from the first to the
 * second, once the player has armed the port with a first tap - a second tap calls the
 * wave. The clock is the resting state on purpose:
 * a port that blinked whenever a call was available would blink for most of a run now
 * that the countdown no longer waits for the board to clear.
 */
export function drawSpawnPort(
  ctx: CanvasRenderingContext2D,
  spawn: GridPos,
  secondsLeft: number,
  armed: boolean,
  timeMs: number,
  rotated: boolean,
): void {
  const cx = Math.round((spawn.x + 0.5) * VIRTUAL_TILE);
  const cy = Math.round((spawn.y + 0.5) * VIRTUAL_TILE);

  ctx.fillStyle = armed ? palette.selection : palette.traceInactive;
  for (let i = 0; i < Math.min(secondsLeft, PIP_SLOTS); i++) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / PIP_SLOTS;
    const px = Math.round(cx + Math.cos(angle) * PIP_RADIUS);
    const py = Math.round(cy + Math.sin(angle) * PIP_RADIUS);
    ctx.fillRect(px - 1, py - 1, 2, 2);
  }

  if (armed) {
    // Replaces the port rather than decorating it: `spawnPortCall` is opaque wherever
    // `spawnPort` is, so the armed sprite covers the prerendered port completely.
    //
    // **Drawn on every frame while armed, and the animation lives in the sprite.** The
    // first cut alternated between drawing this and not drawing it, which made the plain
    // port underneath the other half of the blink - and the player read that as the
    // arrows vanishing, which is the wrong verb for a symbol that means "go". Now both
    // chevrons are always on screen and only the light moves between them, so the armed
    // state is one continuous object with something travelling through it. It also makes
    // the covering invariant stronger: there is no longer a frame in which the armed
    // port is not painted at all. `tests/sprites.test.ts` gates every frame of it.
    //
    // Always screen-right, never downstream. The first cut pointed the chevrons along
    // the trace and let the viewport rotation carry them, which is correct as a compass
    // and wrong as a button: `>>` is read as "go", a direction the player knows from
    // every media control they have ever used, and a `>>` pointing up the screen because
    // the phone is upright is a symbol asking to be re-parsed. The board's rotation maps
    // world +y to screen +x, so a quarter turn here cancels it exactly - and it is a
    // quarter turn, so the pixels stay on their integer grid.
    drawSprite(ctx, 'spawnPortCall', Math.floor(timeMs / CALL_CHASE_MS), cx, cy, rotated ? Math.PI / 2 : 0);
  }
}

export function drawProjectiles(ctx: CanvasRenderingContext2D, projectiles: Projectile[]): void {
  for (const projectile of projectiles) {
    const name: SpriteName = projectile.heavy ? 'projectileAes' : 'projectile';
    drawSprite(ctx, name, 0, projectile.x * VIRTUAL_TILE, projectile.y * VIRTUAL_TILE);
  }
}

export function drawGlitchParticles(ctx: CanvasRenderingContext2D, particles: GlitchParticle[]): void {
  for (const particle of particles) {
    ctx.globalAlpha = particleAlpha(particle);
    ctx.fillStyle = particle.color;
    ctx.fillRect(Math.round(particle.x * VIRTUAL_TILE), Math.round(particle.y * VIRTUAL_TILE), 2, 2);
  }
  ctx.globalAlpha = 1;
}

export function drawPlacementPreview(
  ctx: CanvasRenderingContext2D,
  hover: GridPos,
  valid: boolean,
  range: number,
  previewKind: TowerKind,
): void {
  ctx.fillStyle = valid ? palette.placeValid : palette.placeInvalid;
  ctx.fillRect(hover.x * VIRTUAL_TILE, hover.y * VIRTUAL_TILE, VIRTUAL_TILE, VIRTUAL_TILE);

  if (!valid) return;

  const { x: cx, y: cy } = tileCenter(hover.x, hover.y);
  ctx.strokeStyle = TOWER_RING[previewKind];
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.arc(cx, cy, range * VIRTUAL_TILE, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.5;
  drawSprite(ctx, previewKind as SpriteName, 0, cx, cy);
  ctx.globalAlpha = 1;
}

/**
 * The end screen, and only that. The run's numbers used to be painted here too -
 * three labelled lines in the top-left corner - and they are a DOM status bar now
 * (`hud.ts`), which is what let the wave indicator become something you can tap.
 * What is left is the one thing that genuinely belongs on the board: the overlay
 * that covers it when the run is over.
 */
export function drawEndScreen(
  ctx: CanvasRenderingContext2D,
  vp: Viewport,
  gameState: 'playing' | 'won' | 'lost',
): void {
  if (gameState === 'playing') return;

  const ox = vp.offsetX;
  const oy = vp.offsetY;
  // The blit's on-screen footprint, which is the virtual size with the axes swapped
  // when the board is turned. The overlay covers the board; the text stays upright.
  const { width: worldW, height: worldH } = displayedSize(vp);
  const unit = vp.scale * VIRTUAL_TILE; // device px per tile
  const fontSize = Math.max(12 * vp.dpr, unit * 0.42);

  const won = gameState === 'won';
  ctx.fillStyle = 'rgba(10, 14, 20, 0.78)';
  ctx.fillRect(ox, oy, worldW, worldH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = won ? '#39ff88' : '#ff2fd1';
  ctx.font = `bold ${unit}px monospace`;
  ctx.fillText(won ? 'SYSTEM SECURED' : 'GAME OVER', ox + worldW / 2, oy + worldH / 2 - fontSize * 0.6);

  // The tap used to drop straight into a fresh run. It now goes back to the shell,
  // and the line says so: a run that ends *into* the before is what gives records
  // somewhere to be read and a waiting service worker a seam to apply at. The verdict
  // stays here, over the board it was earned on, because that board is half of what a
  // verdict means.
  ctx.font = `${fontSize * 0.6}px monospace`;
  ctx.fillStyle = '#e8f9ff';
  ctx.fillText('TAP TO RETURN', ox + worldW / 2, oy + worldH / 2 + fontSize * 0.8);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

/** Glyph frame for a character: 0 is '+', 1 to 10 are the digits. */
const GLYPH_FRAME: Record<string, number> = Object.fromEntries([...'+0123456789'].map((ch, i) => [ch, i]));
/** Advance between glyphs: 3 lit pixels and 1 of gap, the outlines overlapping in it. */
const GLYPH_ADVANCE = 4;
/** How far a floater rises over its life, in virtual pixels. */
const FLOATER_RISE = 12;

/**
 * Each kill's `+N`, rising and fading where it was earned.
 *
 * Upright on screen whichever way the board is blitted, for the reason the spawn port's
 * chevrons are: on a turned board the world is drawn a quarter turn counterclockwise, so
 * screen-right is world +y and screen-up is world +x, and a number laid out along the
 * world's own axes would read sideways and float off to the left.
 *
 * Opaque for the first half of its life and fading through the second: the number has
 * to be read before it is allowed to go.
 */
export function drawCycleFloaters(ctx: CanvasRenderingContext2D, floaters: CycleFloater[], rotated: boolean): void {
  const across = rotated ? { x: 0, y: 1 } : { x: 1, y: 0 };
  const up = rotated ? { x: 1, y: 0 } : { x: 0, y: -1 };
  const turn = rotated ? Math.PI / 2 : 0;

  for (const floater of floaters) {
    const t = floater.ageMs / FLOATER_LIFETIME_MS;
    ctx.globalAlpha = t < 0.5 ? 1 : Math.max(0, 1 - (t - 0.5) * 2);

    const text = `+${floater.amount}`;
    const rise = FLOATER_RISE * t;
    const start = -((text.length - 1) * GLYPH_ADVANCE) / 2;
    const ox = floater.x * VIRTUAL_TILE + up.x * rise;
    const oy = floater.y * VIRTUAL_TILE + up.y * rise;
    for (let i = 0; i < text.length; i++) {
      const offset = start + i * GLYPH_ADVANCE;
      // Rounded per glyph so the font stays on the pixel grid while it rises.
      drawSprite(ctx, 'glyph', GLYPH_FRAME[text[i]], Math.round(ox + across.x * offset), Math.round(oy + across.y * offset), turn);
    }
  }
  ctx.globalAlpha = 1;
}
