import { describe, expect, it } from 'vitest';
import {
  ABILITIES,
  CORE,
  ENEMIES,
  MAX_INTEGRITY,
  MAX_PROCESSING,
  PIERCE_DAMAGE,
  POINTS_PER_SECOND,
  PROCESSING_REGEN,
  PULSE_RADIUS,
  SHIELD_DURATION,
  SPAWN_DISTANCE,
  SWARM_SIZE,
  begin,
  buttonAt,
  BUTTONS,
  chooseKind,
  createState,
  deploy,
  distanceToCore,
  score,
  spawnInterval,
  spawnWave,
  step,
  takeFinalScore,
  type Enemy,
  type EnemyKind,
} from './game';

function playing() {
  const state = createState();
  begin(state);
  // Keep tests free of random waves unless they ask for one.
  state.nextSpawn = Infinity;
  return state;
}

function enemy(kind: EnemyKind, x: number, y: number): Enemy {
  return { kind, x, y, hp: ENEMIES[kind].hp };
}

/** An enemy just outside the core, about to hit it. */
function touching(kind: EnemyKind): Enemy {
  return enemy(kind, CORE.x + CORE.radius + ENEMIES[kind].radius + 1, CORE.y);
}

describe('black ice', () => {
  it('starts on the briefing screen with full integrity and processing', () => {
    const state = createState();
    expect(state.phase).toBe('ready');
    expect(state.integrity).toBe(MAX_INTEGRITY);
    expect(state.processing).toBe(MAX_PROCESSING);
    step(state, 5, () => 0);
    expect(state.elapsed).toBe(0);
    expect(state.enemies).toHaveLength(0);
    begin(state);
    expect(state.phase).toBe('playing');
  });

  it('gives every ability a different cost and cooldown', () => {
    const costs = Object.values(ABILITIES).map((a) => a.cost);
    const cooldowns = Object.values(ABILITIES).map((a) => a.cooldown);
    expect(new Set(costs).size).toBe(3);
    expect(new Set(cooldowns).size).toBe(3);
  });

  describe('spawning', () => {
    it('sends only drones for the first 10 s, then swarms, then breakers after 20 s', () => {
      expect(chooseKind(0, 0)).toBe('drone');
      expect(chooseKind(10, 0.3)).toBe('swarm');
      expect(chooseKind(19, 0.1)).toBe('swarm');
      expect(chooseKind(20, 0.1)).toBe('breaker');
      expect(chooseKind(30, 0.9)).toBe('drone');
    });

    it('speeds the waves up over time, down to one every half second', () => {
      expect(spawnInterval(0)).toBeCloseTo(1.6);
      expect(spawnInterval(30)).toBeCloseTo(1);
      expect(spawnInterval(500)).toBe(0.5);
    });

    it('spawns a swarm as four constructs on the spawn circle', () => {
      const state = playing();
      state.elapsed = 12;
      spawnWave(state, () => 0.3);
      expect(state.enemies).toHaveLength(SWARM_SIZE);
      for (const e of state.enemies) {
        expect(e.kind).toBe('swarm');
        expect(distanceToCore(e)).toBeCloseTo(SPAWN_DISTANCE);
      }
    });

    it('spawns the first wave after one second', () => {
      const state = createState();
      begin(state);
      step(state, 0.9, () => 0.5);
      expect(state.enemies).toHaveLength(0);
      step(state, 0.2, () => 0.5);
      expect(state.enemies).toHaveLength(1);
      expect(state.enemies[0].kind).toBe('drone');
    });

    it('moves constructs towards the core at their own speed', () => {
      const state = playing();
      state.enemies.push(
        enemy('drone', CORE.x + 300, CORE.y),
        enemy('breaker', CORE.x - 300, CORE.y),
      );
      step(state, 1);
      expect(distanceToCore(state.enemies[0])).toBeCloseTo(300 - ENEMIES.drone.speed);
      expect(distanceToCore(state.enemies[1])).toBeCloseTo(300 - ENEMIES.breaker.speed);
    });
  });

  describe('abilities', () => {
    it('Pierce deals two damage to the threat under the pointer', () => {
      const state = playing();
      const breaker = enemy('breaker', 600, 200);
      state.enemies.push(breaker);
      expect(deploy(state, 'pierce', 605, 200)).toBe(true);
      expect(breaker.hp).toBe(ENEMIES.breaker.hp - PIERCE_DAMAGE);
      expect(state.processing).toBe(MAX_PROCESSING - ABILITIES.pierce.cost);
      expect(state.cooldowns.pierce).toBe(ABILITIES.pierce.cooldown);
    });

    it('Pierce with nothing under it costs nothing', () => {
      const state = playing();
      state.enemies.push(enemy('drone', 600, 200));
      expect(deploy(state, 'pierce', 100, 100)).toBe(false);
      expect(state.processing).toBe(MAX_PROCESSING);
      expect(state.cooldowns.pierce).toBe(0);
    });

    it('Pulse damages every threat in its radius and nothing outside it', () => {
      const state = playing();
      state.enemies.push(
        enemy('swarm', 600, 200),
        enemy('swarm', 620, 210),
        enemy('breaker', 640, 200),
        enemy('drone', 600 + PULSE_RADIUS + 40, 200),
      );
      expect(deploy(state, 'pulse', 600, 200)).toBe(true);
      expect(state.enemies.map((e) => [e.kind, e.hp])).toEqual([
        ['breaker', ENEMIES.breaker.hp - 1],
        ['drone', 1],
      ]);
      expect(state.kills).toBe(2);
      expect(state.processing).toBe(MAX_PROCESSING - ABILITIES.pulse.cost);
    });

    it('refuses an ability on cooldown or without enough processing', () => {
      const state = playing();
      expect(deploy(state, 'pulse', 400, 100)).toBe(true);
      expect(deploy(state, 'pulse', 400, 100)).toBe(false);
      step(state, ABILITIES.pulse.cooldown);
      state.processing = ABILITIES.pulse.cost - 1;
      expect(deploy(state, 'pulse', 400, 100)).toBe(false);
      state.processing = ABILITIES.pulse.cost;
      expect(deploy(state, 'pulse', 400, 100)).toBe(true);
      expect(state.processing).toBe(0);
    });

    it('regenerates processing over time, never above the maximum', () => {
      const state = playing();
      state.processing = 0;
      step(state, 1);
      expect(state.processing).toBeCloseTo(PROCESSING_REGEN);
      step(state, 60);
      expect(state.processing).toBe(MAX_PROCESSING);
    });

    it('does nothing outside a run', () => {
      const state = createState();
      expect(deploy(state, 'shield', 0, 0)).toBe(false);
    });
  });

  describe('hits and the shield', () => {
    it('takes a construct off the board and its damage off integrity when it reaches the core', () => {
      const state = playing();
      state.enemies.push(touching('breaker'));
      step(state, 0.1);
      expect(state.enemies).toHaveLength(0);
      expect(state.integrity).toBe(MAX_INTEGRITY - ENEMIES.breaker.damage);
      expect(state.kills).toBe(0);
    });

    it('blocks hits while the shield is up, and stops blocking when it expires', () => {
      const state = playing();
      expect(deploy(state, 'shield', 0, 0)).toBe(true);
      expect(state.shield).toBe(SHIELD_DURATION);
      state.enemies.push(touching('drone'));
      step(state, 0.1);
      expect(state.integrity).toBe(MAX_INTEGRITY);
      expect(state.enemies).toHaveLength(0);

      step(state, SHIELD_DURATION);
      expect(state.shield).toBe(0);
      state.enemies.push(touching('drone'));
      step(state, 0.1);
      expect(state.integrity).toBe(MAX_INTEGRITY - ENEMIES.drone.damage);
    });

    it('blocks a hit that lands before the shield expires within the same step', () => {
      const state = playing();
      state.integrity = ENEMIES.drone.damage;
      state.shield = 0.03;
      // One pixel out, a drone touches the core after about 0.011 s.
      state.enemies.push(touching('drone'));
      step(state, 0.05);
      expect(state.shield).toBe(0);
      expect(state.enemies).toHaveLength(0);
      expect(state.integrity).toBe(ENEMIES.drone.damage);
      expect(state.phase).toBe('playing');
      expect(state.kills).toBe(0);
    });

    it('lets through a hit that lands after the shield expires within the same step', () => {
      const state = playing();
      state.shield = 0.03;
      // 0.04 s away at drone speed, after the shield's 0.03 s run out.
      state.enemies.push(
        enemy(
          'drone',
          CORE.x + CORE.radius + ENEMIES.drone.radius + 0.04 * ENEMIES.drone.speed,
          CORE.y,
        ),
      );
      step(state, 0.05);
      expect(state.enemies).toHaveLength(0);
      expect(state.integrity).toBe(MAX_INTEGRITY - ENEMIES.drone.damage);
    });

    it('judges each of several hits in one step at its own instant', () => {
      const state = playing();
      state.integrity = ENEMIES.drone.damage + 5;
      state.shield = 0.03;
      const contact = CORE.x + CORE.radius + ENEMIES.drone.radius;
      state.enemies.push(
        enemy('drone', contact + 1, CORE.y),
        enemy('drone', contact + 0.04 * ENEMIES.drone.speed, CORE.y + 1),
        enemy('drone', contact + 10, CORE.y - 1),
      );
      step(state, 0.05);
      // The first is blocked, the second lands after expiry, the third is
      // still on its way.
      expect(state.enemies).toHaveLength(1);
      expect(state.integrity).toBe(5);
      expect(state.phase).toBe('playing');
      expect(takeFinalScore(state)).toBeUndefined();

      step(state, 0.1);
      expect(state.enemies).toHaveLength(0);
      expect(state.integrity).toBe(0);
      expect(state.phase).toBe('over');
      expect(state.kills).toBe(0);
      expect(takeFinalScore(state)).toBe(0);
    });

    it('keeps the shield on cooldown after it expires', () => {
      const state = playing();
      deploy(state, 'shield', 0, 0);
      step(state, SHIELD_DURATION + 0.1);
      expect(deploy(state, 'shield', 0, 0)).toBe(false);
      step(state, ABILITIES.shield.cooldown);
      expect(deploy(state, 'shield', 0, 0)).toBe(true);
    });
  });

  describe('scoring and the end of a run', () => {
    it('scores whole seconds survived plus points for threats destroyed', () => {
      const state = playing();
      step(state, 3.7);
      expect(score(state)).toBe(3 * POINTS_PER_SECOND);
      state.enemies.push(enemy('drone', 600, 200));
      deploy(state, 'pierce', 600, 200);
      expect(state.kills).toBe(1);
      expect(score(state)).toBe(3 * POINTS_PER_SECOND + ENEMIES.drone.points);
    });

    it('ends the run when integrity reaches zero, never below', () => {
      const state = playing();
      state.integrity = 5;
      state.enemies.push(touching('breaker'));
      step(state, 0.1);
      expect(state.integrity).toBe(0);
      expect(state.phase).toBe('over');
      const elapsed = state.elapsed;
      step(state, 5);
      expect(state.elapsed).toBe(elapsed);
      expect(deploy(state, 'shield', 0, 0)).toBe(false);
    });

    it('hands out the final score exactly once per finished run', () => {
      const state = playing();
      expect(takeFinalScore(state)).toBeUndefined();
      step(state, 2);
      state.integrity = 1;
      state.enemies.push(touching('drone'));
      step(state, 0.1);
      expect(takeFinalScore(state)).toBe(2 * POINTS_PER_SECOND);
      expect(takeFinalScore(state)).toBeUndefined();
      expect(takeFinalScore(createState())).toBeUndefined();
    });
  });

  it('finds the ability button under a tap', () => {
    for (const button of BUTTONS) {
      expect(buttonAt(button.x + 5, button.y + 5)?.ability).toBe(button.ability);
    }
    expect(buttonAt(CORE.x, CORE.y)).toBeUndefined();
  });
});
