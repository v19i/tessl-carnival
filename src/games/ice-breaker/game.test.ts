import { describe, expect, it } from 'vitest';
import {
  COLS,
  CORE_POINTS,
  DATA_POINTS,
  DECRYPT_POINTS,
  ESCAPE_BONUS,
  ICE_TRACE,
  MAX_TRACE,
  MOVE_TRACE,
  PROXY_RELIEF,
  ROWS,
  START_DECRYPTS,
  TRACE_POINTS,
  TRAP_TRACE,
  createState,
  finalScore,
  findRoute,
  generateNetwork,
  indexOf,
  move,
  neighbourInDirection,
  type IceBreakerState,
  type NodeKind,
} from './game';

/** A seeded random source, so every test sees the same networks. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A state on a hand-made network: a single row of linked nodes, entry at the
 * left, with the kinds given, so each test controls exactly what is where.
 */
function lineState(kinds: NodeKind[]): IceBreakerState {
  const state = createState(seeded(1));
  const count = COLS * ROWS;
  const nodes = Array.from({ length: count }, (_, i) => ({
    col: i % COLS,
    row: Math.floor(i / COLS),
    kind: 'empty' as NodeKind,
  }));
  const links: number[][] = Array.from({ length: count }, () => []);
  kinds.forEach((kind, col) => {
    nodes[col].kind = kind;
    if (col > 0) {
      links[col].push(col - 1);
      links[col - 1].push(col);
    }
  });
  state.network = {
    nodes,
    links,
    entry: 0,
    exit: kinds.indexOf('exit'),
    core: kinds.indexOf('core'),
  };
  state.at = 0;
  state.cleared = new Array<boolean>(count).fill(false);
  state.revealed = new Array<boolean>(count).fill(false);
  return state;
}

describe('ice breaker network', () => {
  it('always generates a network with a route to the core and out', () => {
    for (let seed = 0; seed < 300; seed++) {
      const network = generateNetwork(seeded(seed));
      const route = findRoute(network);
      expect(route, `seed ${seed}`).not.toBeNull();
      expect(route).toContain(network.core);
      expect(route?.at(-1)).toBe(network.exit);
    }
  });

  it('wins every generated round by following the planned route', () => {
    for (let seed = 0; seed < 300; seed++) {
      const state = createState(seeded(seed));
      const route = findRoute(state.network) ?? [];
      for (const node of route) expect(move(state, node)).toBe('moved');
      expect(state.phase, `seed ${seed}`).toBe('escaped');
    }
  });

  /** The trace a route costs if every ICE and trap on it costs its most. */
  const worstTrace = (network: ReturnType<typeof generateNetwork>, route: number[]) =>
    route.reduce((total, node) => {
      const kind = network.nodes[node].kind;
      const extra = kind === 'ice' ? ICE_TRACE : kind === 'trap' ? TRAP_TRACE : 0;
      return total + MOVE_TRACE + extra;
    }, 0);

  /** Makers of random sources that make every attempt come out the same, or nearly. */
  const adversarial: [string, () => () => number][] = [
    ['always 0.99', () => () => 0.99],
    ['always 0.999999', () => () => 0.999999],
    ['always 0.5', () => () => 0.5],
    ['always 0', () => () => 0],
    [
      'alternating 0 and 0.99',
      () => {
        let calls = 0;
        return () => (calls++ % 2 === 0 ? 0 : 0.99);
      },
    ],
    [
      'cycling 0.25, 0.75, 0.99',
      () => {
        const values = [0.25, 0.75, 0.99];
        let i = 0;
        return () => values[i++ % values.length];
      },
    ],
  ];

  it.each(adversarial)('still generates a winnable network when the source is %s', (_, source) => {
    const network = generateNetwork(source());
    const route = findRoute(network);
    expect(route).not.toBeNull();
    expect(route).toContain(network.core);
    expect(route?.at(-1)).toBe(network.exit);
    expect(worstTrace(network, route ?? [])).toBeLessThan(MAX_TRACE);
  });

  it.each(adversarial)('wins by following the route when the source is %s', (_, source) => {
    const state = createState(source());
    const route = findRoute(state.network) ?? [];
    for (const node of route) expect(move(state, node)).toBe('moved');
    expect(state.phase).toBe('escaped');
    expect(state.trace).toBeLessThan(MAX_TRACE);
  });

  it('falls back to a short corridor when every random attempt fails', () => {
    // With a constant 0.99 every attempt is the same snaking tree, 62 moves
    // from entry to core to exit, so only the fallback corridor can save it.
    const network = generateNetwork(() => 0.99);
    const route = findRoute(network) ?? [];
    expect(route.length).toBeGreaterThan(0);
    expect(route.length).toBeLessThanOrEqual(20);
  });

  it('links only grid neighbours, both ways, and joins every node', () => {
    const { links } = generateNetwork(seeded(7));
    links.forEach((neighbours, a) => {
      for (const b of neighbours) {
        expect(links[b]).toContain(a);
        expect([1, COLS]).toContain(Math.abs(a - b));
      }
    });
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length > 0) {
      for (const n of links[queue.shift() ?? 0]) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    expect(seen.size).toBe(COLS * ROWS);
  });

  it('is the same network for the same random source', () => {
    expect(generateNetwork(seeded(42))).toEqual(generateNetwork(seeded(42)));
  });

  it('finds no route when ICE walls off the core and there are no decrypts', () => {
    const state = lineState(['entry', 'exit', 'ice', 'core']);
    expect(findRoute(state.network, 0)).toBeNull();
    expect(findRoute(state.network, 2)).toEqual([1, 2, 3, 2, 1]);
  });
});

describe('ice breaker play', () => {
  it('starts at the entry with no trace, full decrypts and the neighbours revealed', () => {
    const state = createState(seeded(3));
    const { network } = state;
    expect(state.at).toBe(network.entry);
    expect(state.trace).toBe(0);
    expect(state.decrypts).toBe(START_DECRYPTS);
    expect(state.phase).toBe('playing');
    expect(state.revealed[network.core]).toBe(true);
    expect(state.revealed[network.exit]).toBe(true);
    for (const n of network.links[network.entry]) expect(state.revealed[n]).toBe(true);
    const hidden = state.revealed.filter((known) => !known).length;
    expect(hidden).toBeGreaterThan(0);
  });

  it('adds trace for every move and reveals what is next to you', () => {
    const state = lineState(['entry', 'empty', 'empty', 'exit', 'core']);
    expect(move(state, 1)).toBe('moved');
    expect(state.trace).toBe(MOVE_TRACE);
    expect(state.revealed[2]).toBe(true);
    expect(state.revealed[3]).toBe(false);
    expect(move(state, 0)).toBe('moved');
    expect(state.trace).toBe(2 * MOVE_TRACE);
  });

  it('only moves along a link', () => {
    const state = lineState(['entry', 'empty', 'exit', 'core']);
    expect(move(state, 2)).toBe('no-link');
    expect(move(state, indexOf(0, 1))).toBe('no-link');
    expect(state.at).toBe(0);
    expect(state.trace).toBe(0);
  });

  it('finds the linked neighbour in a direction', () => {
    const state = lineState(['entry', 'empty', 'exit', 'core']);
    expect(neighbourInDirection(state, 1, 0)).toBe(1);
    expect(neighbourInDirection(state, 0, 1)).toBe(-1);
    expect(neighbourInDirection(state, -1, 0)).toBe(-1);
  });

  it('spends a decrypt and extra trace to crack ICE, once', () => {
    const state = lineState(['entry', 'ice', 'exit', 'core']);
    move(state, 1);
    expect(state.decrypts).toBe(START_DECRYPTS - 1);
    expect(state.trace).toBe(MOVE_TRACE + ICE_TRACE);
    move(state, 0);
    move(state, 1);
    expect(state.decrypts).toBe(START_DECRYPTS - 1);
    expect(state.trace).toBe(3 * MOVE_TRACE + ICE_TRACE);
  });

  it('is locked out of ICE without decrypts, at no cost', () => {
    const state = lineState(['entry', 'ice', 'exit', 'core']);
    state.decrypts = 0;
    expect(move(state, 1)).toBe('locked');
    expect(state.at).toBe(0);
    expect(state.trace).toBe(0);
  });

  it('springs a trap only the first time', () => {
    const state = lineState(['entry', 'trap', 'exit', 'core']);
    move(state, 1);
    expect(state.trace).toBe(MOVE_TRACE + TRAP_TRACE);
    move(state, 0);
    move(state, 1);
    expect(state.trace).toBe(3 * MOVE_TRACE + TRAP_TRACE);
  });

  it('picks up keys, proxies and data once each', () => {
    const state = lineState(['entry', 'key', 'proxy', 'data', 'exit', 'core']);
    state.trace = 10;
    move(state, 1);
    expect(state.decrypts).toBe(START_DECRYPTS + 1);
    move(state, 2);
    expect(state.trace).toBe(10 + 2 * MOVE_TRACE - PROXY_RELIEF);
    move(state, 3);
    move(state, 2);
    move(state, 3);
    expect(state.data).toBe(1);
    expect(state.decrypts).toBe(START_DECRYPTS + 1);
    expect(state.trace).toBe(10 + 5 * MOVE_TRACE - PROXY_RELIEF);
  });

  it('never lets a proxy take trace below zero', () => {
    const state = lineState(['entry', 'proxy', 'exit', 'core']);
    move(state, 1);
    expect(state.trace).toBe(0);
  });

  it('needs the core before the exit lets you out', () => {
    const state = lineState(['entry', 'exit', 'core']);
    move(state, 1);
    expect(state.phase).toBe('playing');
    move(state, 2);
    expect(state.hasCore).toBe(true);
    move(state, 1);
    expect(state.phase).toBe('escaped');
    expect(move(state, 2)).toBe('over');
  });

  it('is caught when trace reaches the limit, even on the exit', () => {
    const state = lineState(['entry', 'exit', 'core']);
    state.hasCore = true;
    state.trace = MAX_TRACE - MOVE_TRACE;
    move(state, 1);
    expect(state.phase).toBe('caught');
    expect(state.score).toBe(0);
    expect(move(state, 0)).toBe('over');
  });

  it('scores an escape for the payload, data, spare trace and spare decrypts', () => {
    const state = lineState(['entry', 'data', 'core', 'exit']);
    move(state, 1);
    move(state, 2);
    move(state, 3);
    expect(state.phase).toBe('escaped');
    expect(state.score).toBe(
      ESCAPE_BONUS +
        CORE_POINTS +
        DATA_POINTS +
        (MAX_TRACE - 3 * MOVE_TRACE) * TRACE_POINTS +
        START_DECRYPTS * DECRYPT_POINTS,
    );
    expect(finalScore(state)).toBe(state.score);
  });

  it('scores a faster escape higher than a slower one', () => {
    const fast = lineState(['entry', 'core', 'exit']);
    move(fast, 1);
    move(fast, 2);
    const slow = lineState(['entry', 'core', 'exit']);
    move(slow, 1);
    move(slow, 0);
    move(slow, 1);
    move(slow, 2);
    expect(fast.score).toBeGreaterThan(slow.score);
  });

  it('scores nothing until the round ends', () => {
    const state = lineState(['entry', 'data', 'core', 'exit']);
    move(state, 1);
    move(state, 2);
    expect(state.score).toBe(0);
  });
});
