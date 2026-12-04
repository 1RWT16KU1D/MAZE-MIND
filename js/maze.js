(function (root) {
  'use strict';

  const CELL_TYPES = Object.freeze({
    UNKNOWN: 'UNKNOWN',
    WALL: 'WALL',
    EMPTY: 'EMPTY',
    KEY: 'KEY',
    LOCKED_DOOR: 'LOCKED_DOOR',
    OPEN_DOOR: 'OPEN_DOOR',
    SWITCH: 'SWITCH',
    BARRIER: 'BARRIER',
    OPEN_BARRIER: 'OPEN_BARRIER',
    TELEPORTER: 'TELEPORTER',
    HAZARD: 'HAZARD',
    EXIT: 'EXIT'
  });

  const DIRECTIONS = Object.freeze([
    { name: 'NORTH', label: 'North', dr: -1, dc: 0 },
    { name: 'EAST', label: 'East', dr: 0, dc: 1 },
    { name: 'SOUTH', label: 'South', dr: 1, dc: 0 },
    { name: 'WEST', label: 'West', dr: 0, dc: -1 }
  ]);

  const DIMENSIONS = Object.freeze([11, 15, 19, 21]);

  const SCENARIOS = Object.freeze({
    classic: {
      id: 'classic',
      name: '1. Classic Labyrinth (11x11)',
      description: '11x11 maze with dead ends, an alternate route, a key, and a locked door guarding the exit.',
      layout: [
        '###########',
        '#S..#...#.#',
        '#.#.#.#.#.#',
        '#.#...#...#',
        '#.###.###.#',
        '#.#K..#...#',
        '#.#.#.#.###',
        '#.....#...#',
        '#.###.#.#D#',
        '#...#...#E#',
        '###########'
      ]
    },
    key_door: {
      id: 'key_door',
      name: '2. Key & Locked Door (9x9)',
      description: '9x9 scenario where the locked door is encountered early, requiring key discovery and backtracking.',
      layout: [
        '#########',
        '#S.D...E#',
        '#.#.#####',
        '#.#.....#',
        '#.###.#.#',
        '#...#.#.#',
        '###.#.#.#',
        '#K......#',
        '#########'
      ]
    },
    dead_end: {
      id: 'dead_end',
      name: '3. Dead End & Alternate Route (9x9)',
      description: '9x9 scenario with prominent dead ends that the agent must remember and bypass via alternate corridors.',
      layout: [
        '#########',
        '#S....#K#',
        '#.###.#.#',
        '#.#...#.#',
        '#.#.###.#',
        '#.......#',
        '#.#####D#',
        '#.....#E#',
        '#########'
      ]
    },
    complex_15: {
      id: 'complex_15',
      name: '4. Multi-Lock Vault (15x15)',
      description: '15x15 interconnected maze with two keys/doors (A & B), a switch-barrier, teleporters, and a hazard.',
      layout: [
        '###############',
        '#S..#.....#..K#',
        '#.#.#.###.#.#.#',
        '#.#...#.#...#.#',
        '#.#####.###.#.#',
        '#...1.#...#...#',
        '###.#.###.#.###',
        '#T..#...#.#...#',
        '#.#####.#.###.#',
        '#.#H..#.#...#.#',
        '#.#.#.#.###.#.#',
        '#...#...#..T#.#',
        '#.#######.#####',
        '#a......B.Ab.E#',
        '###############'
      ],
      // Custom legend mapping for ASCII:
      // 1 = Switch S1->B1, B = Barrier B1
      // a = Key A, A = Door A; K = Key B, b = Door B
      // T = Teleporter T1, H = Hazard
      legend: {
        'a': { type: CELL_TYPES.KEY, id: 'A' },
        'A': { type: CELL_TYPES.LOCKED_DOOR, id: 'A' },
        'K': { type: CELL_TYPES.KEY, id: 'B' },
        'b': { type: CELL_TYPES.LOCKED_DOOR, id: 'B' },
        '1': { type: CELL_TYPES.SWITCH, id: 'S1', targetId: 'B1', activated: false },
        'B': { type: CELL_TYPES.BARRIER, id: 'B1', open: false },
        'T': { type: CELL_TYPES.TELEPORTER, id: 'T1' },
        'H': { type: CELL_TYPES.HAZARD }
      }
    }
  });

  function makeCell(type, extra = {}) {
    return Object.assign({ type }, extra);
  }

  function cloneCell(cell) {
    return cell ? Object.assign({}, cell) : makeCell(CELL_TYPES.EMPTY);
  }

  function parseLayout(layout, customLegend = null) {
    const rows = layout.length;
    const cols = layout[0].length;
    const grid = [];
    let startPos = null;
    let exitPos = null;

    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const ch = layout[r][c];
        if (customLegend && customLegend[ch]) {
          row.push(cloneCell(customLegend[ch]));
        } else if (ch === '#') {
          row.push(makeCell(CELL_TYPES.WALL));
        } else if (ch === 'S') {
          startPos = { row: r, col: c };
          row.push(makeCell(CELL_TYPES.EMPTY));
        } else if (ch === 'E') {
          exitPos = { row: r, col: c };
          row.push(makeCell(CELL_TYPES.EXIT));
        } else if (ch === 'K') {
          row.push(makeCell(CELL_TYPES.KEY, { id: 'A' }));
        } else if (ch === 'D') {
          row.push(makeCell(CELL_TYPES.LOCKED_DOOR, { id: 'A' }));
        } else {
          row.push(makeCell(CELL_TYPES.EMPTY));
        }
      }
      grid.push(row);
    }

    if (!startPos) {
      throw new Error('Maze layout must contain a start position "S".');
    }

    return { rows, cols, grid, startPos, exitPos };
  }

  function getScenario(scenarioId) {
    const scenario = SCENARIOS[scenarioId] || SCENARIOS.classic;
    const parsed = parseLayout(scenario.layout, scenario.legend || null);
    return {
      id: scenario.id,
      name: scenario.name,
      description: scenario.description,
      ...parsed
    };
  }

  const MazeModule = {
    CELL_TYPES,
    DIRECTIONS,
    DIMENSIONS,
    SCENARIOS,
    makeCell,
    cloneCell,
    parseLayout,
    getScenario
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MazeModule;
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.Maze = MazeModule;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
