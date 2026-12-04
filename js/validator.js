(function (root) {
  'use strict';

  const MazeMod = (typeof module !== 'undefined' && module.exports)
    ? require('./maze.js')
    : root.MazeMind.Maze;

  const { CELL_TYPES, DIRECTIONS } = MazeMod;

  function validateMaze(mazeData) {
    const errors = [];
    const warnings = [];

    if (!mazeData || !Array.isArray(mazeData.grid) || mazeData.grid.length < 5) {
      return { valid: false, errors: ['Maze grid is missing or too small (minimum 5x5).'], warnings, shortestPathLength: null };
    }

    const rows = mazeData.rows || mazeData.grid.length;
    const cols = mazeData.cols || mazeData.grid[0].length;
    const grid = mazeData.grid;

    // 1. Validate Start
    const startPos = mazeData.startPos;
    if (
      !startPos ||
      startPos.row < 0 || startPos.row >= rows ||
      startPos.col < 0 || startPos.col >= cols
    ) {
      errors.push('Exactly one valid Start (S) position inside the grid is required.');
    } else {
      const startCell = grid[startPos.row][startPos.col];
      if (startCell && startCell.type !== CELL_TYPES.EMPTY) {
        errors.push('Start position must be on an empty corridor cell.');
      }
    }

    // 2. Scan objects
    const exits = [];
    const keysById = new Map();
    const doorsById = new Map();
    const switchesByTarget = new Map();
    const barriersById = new Map();
    const teleportersById = new Map();

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = grid[r][c];
        if (!cell) continue;
        if (cell.type === CELL_TYPES.EXIT) {
          exits.push({ row: r, col: c });
        } else if (cell.type === CELL_TYPES.KEY) {
          const id = cell.id || 'A';
          if (!keysById.has(id)) keysById.set(id, []);
          keysById.get(id).push({ row: r, col: c });
        } else if (cell.type === CELL_TYPES.LOCKED_DOOR) {
          const id = cell.id || 'A';
          if (!doorsById.has(id)) doorsById.set(id, []);
          doorsById.get(id).push({ row: r, col: c });
        } else if (cell.type === CELL_TYPES.SWITCH) {
          const targetId = cell.targetId || 'B1';
          if (!switchesByTarget.has(targetId)) switchesByTarget.set(targetId, []);
          switchesByTarget.get(targetId).push({ row: r, col: c, id: cell.id || 'S1' });
        } else if (cell.type === CELL_TYPES.BARRIER) {
          const id = cell.id || 'B1';
          if (!barriersById.has(id)) barriersById.set(id, []);
          barriersById.get(id).push({ row: r, col: c });
        } else if (cell.type === CELL_TYPES.TELEPORTER) {
          const id = cell.id || 'T1';
          if (!teleportersById.has(id)) teleportersById.set(id, []);
          teleportersById.get(id).push({ row: r, col: c });
        }
      }
    }

    if (exits.length !== 1) {
      errors.push(`Exactly one Exit (E) is required (found ${exits.length}).`);
    }

    // 3. Key-Door pairing validation
    for (const [doorId] of doorsById.entries()) {
      if (!keysById.has(doorId)) {
        errors.push(`Locked Door "${doorId}" has no matching Key "${doorId}" in the maze.`);
      }
    }
    for (const [keyId] of keysById.entries()) {
      if (!doorsById.has(keyId)) {
        warnings.push(`Key "${keyId}" has no matching Locked Door "${keyId}".`);
      }
    }

    // 4. Switch-Barrier validation
    for (const [barrierId] of barriersById.entries()) {
      if (!switchesByTarget.has(barrierId)) {
        errors.push(`Barrier "${barrierId}" has no Switch controlling it.`);
      }
    }
    for (const [targetId] of switchesByTarget.entries()) {
      if (!barriersById.has(targetId)) {
        warnings.push(`Switch targeting "${targetId}" has no matching Barrier "${targetId}".`);
      }
    }

    // 5. Teleporter pair validation
    for (const [tpId, coords] of teleportersById.entries()) {
      if (coords.length !== 2) {
        errors.push(`Teleporter "${tpId}" must have exactly 2 endpoints (found ${coords.length}).`);
      }
    }

    if (errors.length > 0) {
      return { valid: false, errors, warnings, shortestPathLength: null };
    }

    // 6. State-space BFS solvability under actual mechanics
    const keyIds = Array.from(keysById.keys());
    const barrierIds = Array.from(barriersById.keys());
    const keyBit = new Map(keyIds.map((id, idx) => [id, 1 << idx]));
    const barrierBit = new Map(barrierIds.map((id, idx) => [id, 1 << idx]));

    const teleporterMap = new Map();
    for (const [, coords] of teleportersById.entries()) {
      if (coords.length === 2) {
        teleporterMap.set(`${coords[0].row},${coords[0].col}`, coords[1]);
        teleporterMap.set(`${coords[1].row},${coords[1].col}`, coords[0]);
      }
    }

    const exitPos = exits[0];
    const startState = {
      row: startPos.row,
      col: startPos.col,
      keys: 0,
      barriers: 0,
      steps: 0
    };

    const queue = [startState];
    const visited = new Set([`${startState.row},${startState.col},0,0`]);
    let shortestPathLength = null;

    while (queue.length > 0) {
      const curr = queue.shift();
      if (curr.row === exitPos.row && curr.col === exitPos.col) {
        shortestPathLength = curr.steps;
        break;
      }

      // Standard cardinal moves
      for (const dir of DIRECTIONS) {
        const nr = curr.row + dir.dr;
        const nc = curr.col + dir.dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;

        const cell = grid[nr][nc];
        if (!cell) continue;
        if (cell.type === CELL_TYPES.WALL || cell.type === CELL_TYPES.HAZARD) continue;

        if (cell.type === CELL_TYPES.LOCKED_DOOR) {
          const bit = keyBit.get(cell.id || 'A') || 0;
          if ((curr.keys & bit) === 0) continue;
        }
        if (cell.type === CELL_TYPES.BARRIER) {
          const bit = barrierBit.get(cell.id || 'B1') || 0;
          if ((curr.barriers & bit) === 0) continue;
        }

        let nextKeys = curr.keys;
        let nextBarriers = curr.barriers;

        if (cell.type === CELL_TYPES.KEY) {
          nextKeys |= (keyBit.get(cell.id || 'A') || 0);
        } else if (cell.type === CELL_TYPES.SWITCH) {
          nextBarriers |= (barrierBit.get(cell.targetId || 'B1') || 0);
        }

        // If stepping onto a teleporter, agent is transported to its pair
        let destRow = nr;
        let destCol = nc;
        if (cell.type === CELL_TYPES.TELEPORTER) {
          const dest = teleporterMap.get(`${nr},${nc}`);
          if (dest) {
            destRow = dest.row;
            destCol = dest.col;
          }
        }

        const stateKey = `${destRow},${destCol},${nextKeys},${nextBarriers}`;
        if (!visited.has(stateKey)) {
          visited.add(stateKey);
          queue.push({
            row: destRow,
            col: destCol,
            keys: nextKeys,
            barriers: nextBarriers,
            steps: curr.steps + 1
          });
        }
      }
    }

    if (shortestPathLength === null) {
      errors.push('Maze is NOT solvable under the actual mechanics (Exit is unreachable from Start).');
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      shortestPathLength
    };
  }

  const ValidatorModule = { validateMaze };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ValidatorModule;
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.Validator = ValidatorModule;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
