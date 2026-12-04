(function (root) {
  'use strict';

  const MazeMod = (typeof module !== 'undefined' && module.exports)
    ? require('./maze.js')
    : root.MazeMind.Maze;

  const { CELL_TYPES, DIRECTIONS, cloneCell, makeCell } = MazeMod;

  class Environment {
    constructor(mazeData) {
      this.rows = mazeData.rows;
      this.cols = mazeData.cols;
      this._grid = mazeData.grid.map((row) => row.map((cell) => cloneCell(cell)));
      this.startPos = { row: mazeData.startPos.row, col: mazeData.startPos.col };
      this.agentPos = { row: mazeData.startPos.row, col: mazeData.startPos.col };

      this.collectedKeys = new Set();
      this.openDoors = new Set();
      this.activatedSwitches = new Set();
      this.openBarriers = new Set();
      this.completed = false;
      this.hazardHits = 0;

      this._teleporterPairs = this._indexTeleporters();
    }

    _indexTeleporters() {
      const byId = new Map();
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const cell = this._grid[r][c];
          if (cell && cell.type === CELL_TYPES.TELEPORTER) {
            const id = cell.id || 'T1';
            if (!byId.has(id)) byId.set(id, []);
            byId.get(id).push({ row: r, col: c });
          }
        }
      }
      const pairs = new Map();
      for (const [, coords] of byId.entries()) {
        if (coords.length === 2) {
          pairs.set(`${coords[0].row},${coords[0].col}`, coords[1]);
          pairs.set(`${coords[1].row},${coords[1].col}`, coords[0]);
        }
      }
      return pairs;
    }

    getDimensions() {
      return { rows: this.rows, cols: this.cols };
    }

    getStartPosition() {
      return { row: this.startPos.row, col: this.startPos.col };
    }

    getAgentPosition() {
      return { row: this.agentPos.row, col: this.agentPos.col };
    }

    isInside(row, col) {
      return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
    }

    /**
     * Strictly enforces local perception: only current cell or 4-adjacent cells
     * (Manhattan distance <= 1) can be queried.
     * Hazards are NOT directly revealed on adjacent cells; instead getLocalClues()
     * provides a local danger clue.
     */
    getLocalCell(row, col) {
      const dist = Math.abs(row - this.agentPos.row) + Math.abs(col - this.agentPos.col);
      if (dist > 1) {
        throw new Error('Perception violation: cannot observe non-adjacent distant cells.');
      }
      if (!this.isInside(row, col)) {
        return makeCell(CELL_TYPES.WALL);
      }
      const cell = this._grid[row][col];
      if (cell.type === CELL_TYPES.HAZARD && dist === 1) {
        return makeCell(CELL_TYPES.EMPTY);
      }
      return cloneCell(cell);
    }

    /**
     * Returns local perceptual clues at the agent's current cell
     * (e.g. hazardNearby if any 4-adjacent cell is an actual HAZARD).
     */
    getLocalClues() {
      let hazardNearby = false;
      for (const dir of DIRECTIONS) {
        const nr = this.agentPos.row + dir.dr;
        const nc = this.agentPos.col + dir.dc;
        if (this.isInside(nr, nc) && this._grid[nr][nc].type === CELL_TYPES.HAZARD) {
          hazardNearby = true;
          break;
        }
      }
      return { hazardNearby };
    }

    attemptMove(directionName) {
      if (this.completed) {
        return {
          success: false,
          reason: 'ALREADY_COMPLETED',
          position: this.getAgentPosition(),
          cell: cloneCell(this._grid[this.agentPos.row][this.agentPos.col]),
          events: [],
          completed: true
        };
      }

      const dir = DIRECTIONS.find((d) => d.name === directionName);
      if (!dir) {
        throw new Error(`Invalid direction: ${directionName}`);
      }

      const targetRow = this.agentPos.row + dir.dr;
      const targetCol = this.agentPos.col + dir.dc;

      if (!this.isInside(targetRow, targetCol)) {
        return {
          success: false,
          reason: 'OUT_OF_BOUNDS',
          direction: dir,
          targetPos: { row: targetRow, col: targetCol },
          position: this.getAgentPosition(),
          cell: makeCell(CELL_TYPES.WALL),
          events: [{ type: 'HIT_WALL' }],
          completed: false
        };
      }

      const targetCell = this._grid[targetRow][targetCol];

      if (targetCell.type === CELL_TYPES.WALL) {
        return {
          success: false,
          reason: 'WALL',
          direction: dir,
          targetPos: { row: targetRow, col: targetCol },
          position: this.getAgentPosition(),
          cell: makeCell(CELL_TYPES.WALL),
          events: [{ type: 'HIT_WALL' }],
          completed: false
        };
      }

      if (targetCell.type === CELL_TYPES.LOCKED_DOOR) {
        const doorId = targetCell.id || 'A';
        if (!this.collectedKeys.has(doorId)) {
          return {
            success: false,
            reason: 'LOCKED_DOOR',
            direction: dir,
            targetPos: { row: targetRow, col: targetCol },
            position: this.getAgentPosition(),
            cell: cloneCell(targetCell),
            events: [{ type: 'DOOR_LOCKED', doorId }],
            completed: false
          };
        }
      }

      if (targetCell.type === CELL_TYPES.BARRIER) {
        const barrierId = targetCell.id || 'B1';
        if (!this.openBarriers.has(barrierId)) {
          return {
            success: false,
            reason: 'BARRIER_CLOSED',
            direction: dir,
            targetPos: { row: targetRow, col: targetCol },
            position: this.getAgentPosition(),
            cell: cloneCell(targetCell),
            events: [{ type: 'BARRIER_BLOCKED', barrierId }],
            completed: false
          };
        }
      }

      if (targetCell.type === CELL_TYPES.HAZARD) {
        this.hazardHits++;
        return {
          success: false,
          reason: 'HAZARD',
          direction: dir,
          targetPos: { row: targetRow, col: targetCol },
          position: this.getAgentPosition(),
          cell: makeCell(CELL_TYPES.HAZARD),
          events: [{ type: 'HAZARD_HIT', pos: { row: targetRow, col: targetCol } }],
          completed: false
        };
      }

      // Valid move
      this.agentPos = { row: targetRow, col: targetCol };
      const events = [];

      if (targetCell.type === CELL_TYPES.KEY) {
        const keyId = targetCell.id || 'A';
        this._grid[targetRow][targetCol] = makeCell(CELL_TYPES.EMPTY);
        this.collectedKeys.add(keyId);
        events.push({ type: 'KEY_COLLECTED', keyId, pos: { row: targetRow, col: targetCol } });
      } else if (targetCell.type === CELL_TYPES.LOCKED_DOOR) {
        const doorId = targetCell.id || 'A';
        this._grid[targetRow][targetCol] = makeCell(CELL_TYPES.OPEN_DOOR, { id: doorId });
        this.openDoors.add(doorId);
        events.push({ type: 'DOOR_OPENED', doorId, pos: { row: targetRow, col: targetCol } });
      } else if (targetCell.type === CELL_TYPES.SWITCH && !targetCell.activated) {
        const switchId = targetCell.id || 'S1';
        const targetId = targetCell.targetId || 'B1';
        targetCell.activated = true;
        this.activatedSwitches.add(switchId);
        this.openBarriers.add(targetId);

        // Open all matching barriers in the environment
        for (let r = 0; r < this.rows; r++) {
          for (let c = 0; c < this.cols; c++) {
            const cell = this._grid[r][c];
            if (cell.type === CELL_TYPES.BARRIER && (cell.id || 'B1') === targetId) {
              this._grid[r][c] = makeCell(CELL_TYPES.OPEN_BARRIER, { id: targetId });
            }
          }
        }
        events.push({
          type: 'SWITCH_ACTIVATED',
          switchId,
          targetId,
          pos: { row: targetRow, col: targetCol }
        });
      } else if (targetCell.type === CELL_TYPES.TELEPORTER) {
        const tpId = targetCell.id || 'T1';
        const dest = this._teleporterPairs.get(`${targetRow},${targetCol}`);
        if (dest) {
          const from = { row: targetRow, col: targetCol };
          this.agentPos = { row: dest.row, col: dest.col };
          events.push({
            type: 'TELEPORTED',
            teleporterId: tpId,
            from,
            to: { row: dest.row, col: dest.col }
          });
        }
      } else if (targetCell.type === CELL_TYPES.EXIT) {
        this.completed = true;
        events.push({ type: 'EXIT_REACHED', pos: { row: targetRow, col: targetCol } });
      }

      return {
        success: true,
        reason: 'MOVED',
        direction: dir,
        targetPos: { row: targetRow, col: targetCol },
        position: this.getAgentPosition(),
        cell: cloneCell(this._grid[this.agentPos.row][this.agentPos.col]),
        events,
        completed: this.completed
      };
    }

    /**
     * For UI debug/inspection view ONLY. Never called by Agent, KnowledgeBase,
     * InferenceEngine, or Planner.
     */
    getActualStateForDebug() {
      return {
        rows: this.rows,
        cols: this.cols,
        grid: this._grid.map((row) => row.map((cell) => cloneCell(cell))),
        startPos: { ...this.startPos },
        agentPos: { ...this.agentPos },
        collectedKeys: Array.from(this.collectedKeys),
        openDoors: Array.from(this.openDoors),
        activatedSwitches: Array.from(this.activatedSwitches),
        openBarriers: Array.from(this.openBarriers),
        hazardHits: this.hazardHits,
        completed: this.completed
      };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Environment };
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.Environment = Environment;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
