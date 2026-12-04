(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const MazeMod = isNode ? require('./maze.js') : root.MazeMind.Maze;
  const ValidatorMod = isNode ? require('./validator.js') : root.MazeMind.Validator;

  const { CELL_TYPES, DIRECTIONS, makeCell } = MazeMod;
  const { validateMaze } = ValidatorMod;

  function hashSeed(seedInput) {
    const str = String(seedInput ?? 'mazemind');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createRng(seedInput) {
    let a = hashSeed(seedInput);
    return function next() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function bfsDistances(grid, rows, cols, startPos) {
    const dist = Array.from({ length: rows }, () => Array(cols).fill(-1));
    const parent = new Map();
    const queue = [{ row: startPos.row, col: startPos.col }];
    dist[startPos.row][startPos.col] = 0;

    while (queue.length > 0) {
      const curr = queue.shift();
      for (const dir of DIRECTIONS) {
        const nr = curr.row + dir.dr;
        const nc = curr.col + dir.dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        if (dist[nr][nc] !== -1) continue;
        if (grid[nr][nc].type === CELL_TYPES.WALL) continue;
        dist[nr][nc] = dist[curr.row][curr.col] + 1;
        parent.set(`${nr},${nc}`, { row: curr.row, col: curr.col });
        queue.push({ row: nr, col: nc });
      }
    }
    return { dist, parent };
  }

  function reconstructPath(parent, startPos, targetPos) {
    const path = [];
    let curr = targetPos;
    const startKey = `${startPos.row},${startPos.col}`;
    while (curr && `${curr.row},${curr.col}` !== startKey) {
      path.push({ row: curr.row, col: curr.col });
      curr = parent.get(`${curr.row},${curr.col}`);
    }
    path.reverse();
    return path;
  }

  function generateMaze({
    size = 15,
    difficulty = 'medium',
    seed = null
  } = {}) {
    const actualSize = size % 2 === 0 ? size + 1 : size;
    const rows = actualSize;
    const cols = actualSize;
    const actualSeed = seed !== null && String(seed).trim() !== ''
      ? String(seed).trim()
      : String(Math.floor(Math.random() * 1000000));

    const rng = createRng(`${actualSeed}:${rows}:${difficulty}`);

    // 1. Initialize all walls
    const grid = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => makeCell(CELL_TYPES.WALL))
    );

    // 2. Randomized DFS from random odd start cell
    const oddRows = [];
    const oddCols = [];
    for (let r = 1; r < rows - 1; r += 2) oddRows.push(r);
    for (let c = 1; c < cols - 1; c += 2) oddCols.push(c);

    const startR = oddRows[Math.floor(rng() * oddRows.length)];
    const startC = oddCols[Math.floor(rng() * oddCols.length)];
    grid[startR][startC] = makeCell(CELL_TYPES.EMPTY);

    const stack = [{ row: startR, col: startC }];
    while (stack.length > 0) {
      const curr = stack[stack.length - 1];
      const dirs = shuffle(DIRECTIONS.slice(), rng);
      let carved = false;

      for (const dir of dirs) {
        const nr = curr.row + dir.dr * 2;
        const nc = curr.col + dir.dc * 2;
        if (nr > 0 && nr < rows - 1 && nc > 0 && nc < cols - 1 && grid[nr][nc].type === CELL_TYPES.WALL) {
          grid[curr.row + dir.dr][curr.col + dir.dc] = makeCell(CELL_TYPES.EMPTY);
          grid[nr][nc] = makeCell(CELL_TYPES.EMPTY);
          stack.push({ row: nr, col: nc });
          carved = true;
          break;
        }
      }

      if (!carved) {
        stack.pop();
      }
    }

    // 3. Add loops/interconnected corridors
    const loopChance = difficulty === 'easy' ? 0.08 : difficulty === 'hard' ? 0.16 : 0.12;
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        if (grid[r][c].type !== CELL_TYPES.WALL) continue;
        const horizOpen = grid[r][c - 1].type === CELL_TYPES.EMPTY && grid[r][c + 1].type === CELL_TYPES.EMPTY;
        const vertOpen = grid[r - 1][c].type === CELL_TYPES.EMPTY && grid[r + 1][c].type === CELL_TYPES.EMPTY;
        if ((horizOpen || vertOpen) && !(horizOpen && vertOpen)) {
          if (rng() < loopChance) {
            grid[r][c] = makeCell(CELL_TYPES.EMPTY);
          }
        }
      }
    }

    // 4. Randomize start & exit positions
    const emptyCells = [];
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        if (grid[r][c].type === CELL_TYPES.EMPTY) {
          emptyCells.push({ row: r, col: c });
        }
      }
    }

    const startPos = emptyCells[Math.floor(rng() * emptyCells.length)];
    const { dist, parent } = bfsDistances(grid, rows, cols, startPos);

    const sortedByDist = emptyCells
      .filter((p) => dist[p.row][p.col] > 0)
      .sort((a, b) => dist[a.row][a.col] - dist[b.row][b.col]);

    let exitPool;
    if (difficulty === 'easy') {
      const minIdx = Math.floor(sortedByDist.length * 0.45);
      const maxIdx = Math.floor(sortedByDist.length * 0.75);
      exitPool = sortedByDist.slice(minIdx, Math.max(minIdx + 1, maxIdx));
    } else {
      const minIdx = Math.floor(sortedByDist.length * 0.75);
      exitPool = sortedByDist.slice(minIdx);
    }

    const exitPos = exitPool[Math.floor(rng() * exitPool.length)] || sortedByDist[sortedByDist.length - 1];
    grid[exitPos.row][exitPos.col] = makeCell(CELL_TYPES.EXIT);

    const mainPath = reconstructPath(parent, startPos, exitPos);

    // 5. Place state-dependent obstacles with solvability guarantee
    const config = {
      easy: { keys: 1, switches: 0, teleporters: 0, hazards: 0 },
      medium: { keys: 1, switches: 1, teleporters: 0, hazards: 1 },
      hard: { keys: 2, switches: 1, teleporters: 1, hazards: 2 }
    }[difficulty] || { keys: 1, switches: 1, teleporters: 0, hazards: 1 };

    const isOccupied = (r, c) =>
      (r === startPos.row && c === startPos.col) ||
      (r === exitPos.row && c === exitPos.col) ||
      grid[r][c].type !== CELL_TYPES.EMPTY;

    const placePairIfValid = (blockerCell, enablerCell, preferMainPathForBlocker = true) => {
      const pathCandidates = mainPath.filter((p) => !isOccupied(p.row, p.col));
      const allCandidates = emptyCells.filter((p) => !isOccupied(p.row, p.col));
      const blockerPool = (preferMainPathForBlocker && pathCandidates.length > 2)
        ? shuffle(pathCandidates.slice(Math.floor(pathCandidates.length * 0.4)), rng)
        : shuffle(allCandidates.slice(), rng);
      const enablerPool = shuffle(allCandidates.slice(), rng);

      for (let bIdx = 0; bIdx < Math.min(blockerPool.length, 10); bIdx++) {
        const bp = blockerPool[bIdx];
        grid[bp.row][bp.col] = blockerCell;

        for (let eIdx = 0; eIdx < Math.min(enablerPool.length, 15); eIdx++) {
          const ep = enablerPool[eIdx];
          if (ep.row === bp.row && ep.col === bp.col) continue;
          if (isOccupied(ep.row, ep.col)) continue;

          grid[ep.row][ep.col] = enablerCell;
          const check = validateMaze({ rows, cols, grid, startPos, exitPos });
          if (check.valid) {
            return true;
          }
          grid[ep.row][ep.col] = makeCell(CELL_TYPES.EMPTY);
        }

        grid[bp.row][bp.col] = makeCell(CELL_TYPES.EMPTY);
      }
      return false;
    };

    const keyIds = ['A', 'B', 'C'];
    for (let i = 0; i < config.keys; i++) {
      const id = keyIds[i];
      placePairIfValid(
        makeCell(CELL_TYPES.LOCKED_DOOR, { id }),
        makeCell(CELL_TYPES.KEY, { id }),
        true
      );
    }

    for (let i = 0; i < config.switches; i++) {
      const sId = `S${i + 1}`;
      const bId = `B${i + 1}`;
      placePairIfValid(
        makeCell(CELL_TYPES.BARRIER, { id: bId, open: false }),
        makeCell(CELL_TYPES.SWITCH, { id: sId, targetId: bId, activated: false }),
        true
      );
    }

    for (let i = 0; i < config.teleporters; i++) {
      const tpId = `T${i + 1}`;
      const candidates = shuffle(emptyCells.filter((p) => !isOccupied(p.row, p.col)), rng);
      if (candidates.length >= 2) {
        const p1 = candidates[0];
        const p2 = candidates.find((p) => Math.abs(p.row - p1.row) + Math.abs(p.col - p1.col) >= 4) || candidates[1];
        grid[p1.row][p1.col] = makeCell(CELL_TYPES.TELEPORTER, { id: tpId });
        grid[p2.row][p2.col] = makeCell(CELL_TYPES.TELEPORTER, { id: tpId });
        const check = validateMaze({ rows, cols, grid, startPos, exitPos });
        if (!check.valid) {
          grid[p1.row][p1.col] = makeCell(CELL_TYPES.EMPTY);
          grid[p2.row][p2.col] = makeCell(CELL_TYPES.EMPTY);
        }
      }
    }

    // Place hazards without breaking solvability and avoiding direct start adjacency
    const hazardCandidates = shuffle(
      emptyCells.filter(
        (p) =>
          !isOccupied(p.row, p.col) &&
          Math.abs(p.row - startPos.row) + Math.abs(p.col - startPos.col) > 1
      ),
      rng
    );
    let placedHazards = 0;
    for (const hp of hazardCandidates) {
      if (placedHazards >= config.hazards) break;
      grid[hp.row][hp.col] = makeCell(CELL_TYPES.HAZARD);
      const check = validateMaze({ rows, cols, grid, startPos, exitPos });
      if (check.valid) {
        placedHazards++;
      } else {
        grid[hp.row][hp.col] = makeCell(CELL_TYPES.EMPTY);
      }
    }

    return {
      id: `procedural_${actualSeed}`,
      name: `Procedural ${rows}x${cols} (${difficulty.toUpperCase()})`,
      description: `Seed "${actualSeed}" • ${rows}x${cols} • ${difficulty} complexity`,
      seed: actualSeed,
      difficulty,
      rows,
      cols,
      grid,
      startPos,
      exitPos
    };
  }

  const GeneratorModule = {
    generateMaze,
    createRng
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GeneratorModule;
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.Generator = GeneratorModule;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
