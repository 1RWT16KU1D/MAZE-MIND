(function (root) {
  'use strict';

  const MazeMod = (typeof module !== 'undefined' && module.exports)
    ? require('./maze.js')
    : root.MazeMind.Maze;

  const { CELL_TYPES, DIRECTIONS, makeCell, cloneCell } = MazeMod;

  class KnowledgeBase {
    constructor(rows, cols, startPos) {
      this.rows = rows;
      this.cols = cols;
      this.startPos = { row: startPos.row, col: startPos.col };

      this.map = Array.from({ length: rows }, () =>
        Array.from({ length: cols }, () => makeCell(CELL_TYPES.UNKNOWN))
      );
      this.map[startPos.row][startPos.col] = makeCell(CELL_TYPES.EMPTY);

      this.visited = new Map(); // "r,c" -> count
      this.visitedOrder = [];
      this.walls = new Set();
      this.emptyCells = new Set([KnowledgeBase.keyOf(startPos.row, startPos.col)]);
      this.prohibitedCells = new Set();

      // Keys & Doors
      this.acquiredKeys = new Set();
      this.inventory = [];
      this.knownKeys = new Map();       // keyId -> { row, col }
      this.knownDoors = new Map();      // doorId -> { row, col, state }
      this.unlockableDoors = new Set(); // doorIds inferred openable
      this.openDoors = new Set();

      // Switches & Barriers
      this.knownSwitches = new Map();   // switchId -> { row, col, activated, targetId }
      this.knownBarriers = new Map();   // barrierId -> [{ row, col }]
      this.switchBarrierLinks = new Map(); // switchId -> barrierId
      this.openBarriers = new Set();

      // Teleporters
      this.knownTeleporters = new Map(); // "r,c" -> { row, col, id }
      this.teleporterLinks = new Map();  // "r,c" -> { row, col, id }

      // Hazards
      this.confirmedSafe = new Set([KnowledgeBase.keyOf(startPos.row, startPos.col)]);
      this.potentialHazards = new Set();
      this.confirmedHazards = new Set();
      this.dangerClueCells = new Set();

      this.knownExitPos = null;
      this.facts = [];
      this._factSet = new Set();
      this.addFact(`Starting position is (${startPos.row},${startPos.col}).`);
    }

    static keyOf(row, col) {
      return `${row},${col}`;
    }

    static parseKey(key) {
      const [r, c] = key.split(',').map(Number);
      return { row: r, col: c };
    }

    isInside(row, col) {
      return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
    }

    getCell(row, col) {
      if (!this.isInside(row, col)) {
        return makeCell(CELL_TYPES.WALL);
      }
      return this.map[row][col];
    }

    getCellType(row, col) {
      return this.getCell(row, col).type;
    }

    setCell(row, col, cellObj) {
      if (!this.isInside(row, col)) return false;

      const nextCell = typeof cellObj === 'string' ? makeCell(cellObj) : cloneCell(cellObj);
      const prevType = this.map[row][col].type;
      this.map[row][col] = nextCell;
      const key = KnowledgeBase.keyOf(row, col);

      if (nextCell.type === CELL_TYPES.WALL) {
        this.walls.add(key);
        this.emptyCells.delete(key);
        this.potentialHazards.delete(key);
      } else if (nextCell.type !== CELL_TYPES.UNKNOWN) {
        this.emptyCells.add(key);
        this.walls.delete(key);
        this.prohibitedCells.delete(key);
      }

      if (nextCell.type === CELL_TYPES.KEY) {
        const keyId = nextCell.id || 'A';
        if (!this.acquiredKeys.has(keyId)) {
          this.knownKeys.set(keyId, { row, col });
        }
      } else if (nextCell.type === CELL_TYPES.LOCKED_DOOR) {
        const doorId = nextCell.id || 'A';
        const state = this.openDoors.has(doorId)
          ? 'OPEN'
          : this.unlockableDoors.has(doorId)
            ? 'UNLOCKABLE'
            : 'LOCKED';
        this.knownDoors.set(doorId, { row, col, state });
      } else if (nextCell.type === CELL_TYPES.OPEN_DOOR) {
        const doorId = nextCell.id || 'A';
        this.openDoors.add(doorId);
        this.knownDoors.set(doorId, { row, col, state: 'OPEN' });
      } else if (nextCell.type === CELL_TYPES.SWITCH) {
        const switchId = nextCell.id || 'S1';
        const existing = this.knownSwitches.get(switchId);
        this.knownSwitches.set(switchId, {
          row,
          col,
          activated: existing ? existing.activated : Boolean(nextCell.activated),
          targetId: existing ? existing.targetId : (nextCell.targetId || null)
        });
      } else if (nextCell.type === CELL_TYPES.BARRIER) {
        const bId = nextCell.id || 'B1';
        const list = this.knownBarriers.get(bId) || [];
        if (!list.some((p) => p.row === row && p.col === col)) {
          list.push({ row, col });
          this.knownBarriers.set(bId, list);
        }
      } else if (nextCell.type === CELL_TYPES.OPEN_BARRIER) {
        const bId = nextCell.id || 'B1';
        this.openBarriers.add(bId);
        const list = this.knownBarriers.get(bId) || [];
        if (!list.some((p) => p.row === row && p.col === col)) {
          list.push({ row, col });
          this.knownBarriers.set(bId, list);
        }
      } else if (nextCell.type === CELL_TYPES.TELEPORTER) {
        this.knownTeleporters.set(key, { row, col, id: nextCell.id || 'T1' });
      }

      return prevType !== nextCell.type;
    }

    markVisited(row, col) {
      const key = KnowledgeBase.keyOf(row, col);
      const count = (this.visited.get(key) || 0) + 1;
      this.visited.set(key, count);
      if (count === 1) {
        this.visitedOrder.push({ row, col });
      }
      this.confirmedSafe.add(key);
      this.potentialHazards.delete(key);
      return count;
    }

    getVisitCount(row, col) {
      return this.visited.get(KnowledgeBase.keyOf(row, col)) || 0;
    }

    isVisited(row, col) {
      return this.getVisitCount(row, col) > 0;
    }

    prohibitCell(row, col) {
      this.prohibitedCells.add(KnowledgeBase.keyOf(row, col));
    }

    isProhibited(row, col) {
      return this.prohibitedCells.has(KnowledgeBase.keyOf(row, col));
    }

    isTraversable(row, col, options = { allowPotentialHazards: false }) {
      if (!this.isInside(row, col)) return false;
      const cell = this.map[row][col];
      const key = KnowledgeBase.keyOf(row, col);

      if (cell.type === CELL_TYPES.UNKNOWN || cell.type === CELL_TYPES.WALL || cell.type === CELL_TYPES.HAZARD) {
        return false;
      }
      if (this.confirmedHazards.has(key)) {
        return false;
      }
      if (!options.allowPotentialHazards && this.potentialHazards.has(key)) {
        return false;
      }
      if (cell.type === CELL_TYPES.LOCKED_DOOR) {
        const doorId = cell.id || 'A';
        return this.openDoors.has(doorId) || this.unlockableDoors.has(doorId);
      }
      if (cell.type === CELL_TYPES.BARRIER) {
        const bId = cell.id || 'B1';
        return this.openBarriers.has(bId);
      }
      if (this.isProhibited(row, col)) {
        return false;
      }
      return true;
    }

    addFact(factText) {
      if (!this._factSet.has(factText)) {
        this._factSet.add(factText);
        this.facts.push(factText);
        return true;
      }
      return false;
    }

    getFrontiers(options = { allowPotentialHazards: false }) {
      const frontiers = [];
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (!this.isTraversable(r, c, options)) continue;
          let hasUnknownNeighbor = false;
          for (const dir of DIRECTIONS) {
            const nr = r + dir.dr;
            const nc = c + dir.dc;
            if (this.isInside(nr, nc) && this.map[nr][nc].type === CELL_TYPES.UNKNOWN) {
              hasUnknownNeighbor = true;
              break;
            }
          }
          if (hasUnknownNeighbor) {
            frontiers.push({ row: r, col: c });
          }
        }
      }
      return frontiers;
    }

    getExploredCount() {
      let count = 0;
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (this.map[r][c].type !== CELL_TYPES.UNKNOWN) {
            count++;
          }
        }
      }
      return count;
    }

    // Legacy compatibility helpers
    get hasKey() {
      return this.acquiredKeys.size > 0;
    }

    get doorOpen() {
      return this.openDoors.size > 0;
    }

    getSnapshot() {
      return {
        rows: this.rows,
        cols: this.cols,
        map: this.map.map((row) => row.map((cell) => cloneCell(cell))),
        walls: Array.from(this.walls).map(KnowledgeBase.parseKey),
        emptyCells: Array.from(this.emptyCells).map(KnowledgeBase.parseKey),
        visited: this.visitedOrder.slice(),
        visitedCount: this.visited.size,
        exploredCount: this.getExploredCount(),
        inventory: this.inventory.slice(),
        acquiredKeys: Array.from(this.acquiredKeys),
        knownKeys: Array.from(this.knownKeys.entries()).map(([id, pos]) => ({ id, ...pos })),
        knownDoors: Array.from(this.knownDoors.entries()).map(([id, info]) => ({ id, ...info })),
        knownSwitches: Array.from(this.knownSwitches.entries()).map(([id, info]) => ({ id, ...info })),
        knownBarriers: Array.from(this.knownBarriers.entries()).map(([id, coords]) => ({
          id,
          coords,
          open: this.openBarriers.has(id)
        })),
        switchBarrierLinks: Array.from(this.switchBarrierLinks.entries()).map(([switchId, barrierId]) => ({
          switchId,
          barrierId
        })),
        teleporterLinks: Array.from(this.teleporterLinks.entries()).map(([fromKey, dest]) => ({
          from: KnowledgeBase.parseKey(fromKey),
          to: { row: dest.row, col: dest.col },
          id: dest.id
        })),
        potentialHazards: Array.from(this.potentialHazards).map(KnowledgeBase.parseKey),
        confirmedHazards: Array.from(this.confirmedHazards).map(KnowledgeBase.parseKey),
        knownExitPos: this.knownExitPos ? { ...this.knownExitPos } : null,
        frontiers: this.getFrontiers({ allowPotentialHazards: false }),
        facts: this.facts.slice()
      };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { KnowledgeBase };
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.KnowledgeBase = KnowledgeBase;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
