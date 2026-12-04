(function (root) {
  'use strict';

  const MazeMod = (typeof module !== 'undefined' && module.exports)
    ? require('./maze.js')
    : root.MazeMind.Maze;

  const { CELL_TYPES, DIRECTIONS } = MazeMod;

  class Planner {
    /**
     * Plans the next route using Breadth-First Search (BFS) strictly on
     * the agent's KnowledgeBase. Prefers routes avoiding potential hazards.
     */
    plan(kb, currentPos) {
      // Pass 1: Strictly safe (avoid confirmed AND potential hazards)
      const safePlan = this._planWithOptions(kb, currentPos, { allowPotentialHazards: false });
      if (safePlan.targetType !== 'NONE') {
        return safePlan;
      }

      // Pass 2: Fallback allowing potential hazards (still avoids confirmed hazards)
      const fallbackPlan = this._planWithOptions(kb, currentPos, { allowPotentialHazards: true });
      if (fallbackPlan.targetType !== 'NONE') {
        fallbackPlan.explanation = `[Cautious Fallback] ${fallbackPlan.explanation}`;
        return fallbackPlan;
      }

      return fallbackPlan;
    }

    _planWithOptions(kb, currentPos, options) {
      // 1. Known EXIT
      if (kb.knownExitPos) {
        const exitPath = this._bfsToTarget(kb, currentPos, kb.knownExitPos, options);
        if (exitPath) {
          return {
            targetType: 'EXIT',
            target: { ...kb.knownExitPos },
            path: exitPath,
            explanation: `BFS found shortest known path (${exitPath.length} steps) to EXIT at (${kb.knownExitPos.row},${kb.knownExitPos.col}).`
          };
        }
      }

      // 2. Discovered uncollected KEY
      for (const [keyId, keyPos] of kb.knownKeys.entries()) {
        if (!kb.acquiredKeys.has(keyId)) {
          const keyPath = this._bfsToTarget(kb, currentPos, keyPos, options);
          if (keyPath) {
            return {
              targetType: 'KEY',
              target: { ...keyPos },
              path: keyPath,
              explanation: `BFS planned route (${keyPath.length} steps) to collect KEY_${keyId} at (${keyPos.row},${keyPos.col}).`
            };
          }
        }
      }

      // 3. Discovered unactivated SWITCH
      for (const [swId, swInfo] of kb.knownSwitches.entries()) {
        if (!swInfo.activated) {
          const swPath = this._bfsToTarget(kb, currentPos, swInfo, options);
          if (swPath) {
            return {
              targetType: 'SWITCH',
              target: { row: swInfo.row, col: swInfo.col },
              path: swPath,
              explanation: `BFS planned route (${swPath.length} steps) to activate Switch "${swId}" at (${swInfo.row},${swInfo.col}).`
            };
          }
        }
      }

      // 4. Nearest unexplored frontier
      const frontierResult = this._bfsToNearestFrontier(kb, currentPos, options);
      if (frontierResult) {
        return {
          targetType: 'FRONTIER',
          target: frontierResult.target,
          path: frontierResult.path,
          explanation: `BFS selected nearest unexplored frontier at (${frontierResult.target.row},${frontierResult.target.col}) (${frontierResult.path.length} steps away).`
        };
      }

      // 5. Unexplored teleporter (known teleporter whose link hasn't been discovered yet)
      for (const [tpKey, tpInfo] of kb.knownTeleporters.entries()) {
        if (!kb.teleporterLinks.has(tpKey)) {
          const tpPath = this._bfsToTarget(kb, currentPos, tpInfo, options);
          if (tpPath && tpPath.length > 0) {
            return {
              targetType: 'TELEPORTER',
              target: { row: tpInfo.row, col: tpInfo.col },
              path: tpPath,
              explanation: `BFS planned route (${tpPath.length} steps) to test Teleporter "${tpInfo.id}" at (${tpInfo.row},${tpInfo.col}).`
            };
          }
        }
      }

      return {
        targetType: 'NONE',
        target: null,
        path: [],
        explanation: 'BFS found no reachable EXIT, objective, or unexplored frontier in Knowledge Base.'
      };
    }

    _hasUnknownNeighbor(kb, row, col) {
      for (const dir of DIRECTIONS) {
        const nr = row + dir.dr;
        const nc = col + dir.dc;
        if (kb.isInside(nr, nc) && kb.getCellType(nr, nc) === CELL_TYPES.UNKNOWN) {
          return true;
        }
      }
      return false;
    }

    _orderedNeighbors(kb, row, col, options) {
      const candidates = [];
      for (const dir of DIRECTIONS) {
        const nr = row + dir.dr;
        const nc = col + dir.dc;
        if (kb.isTraversable(nr, nc, options)) {
          candidates.push({
            row: nr,
            col: nc,
            direction: dir,
            visited: kb.isVisited(nr, nc) ? 1 : 0
          });
        }
      }
      candidates.sort((a, b) => a.visited - b.visited);
      return candidates;
    }

    _bfsToTarget(kb, startPos, targetPos, options) {
      if (startPos.row === targetPos.row && startPos.col === targetPos.col) {
        return [];
      }

      const startKey = `${startPos.row},${startPos.col}`;
      const queue = [{ row: startPos.row, col: startPos.col }];
      const visited = new Set([startKey]);
      const parent = new Map();

      while (queue.length > 0) {
        const curr = queue.shift();
        const currKey = `${curr.row},${curr.col}`;

        for (const nb of this._orderedNeighbors(kb, curr.row, curr.col, options)) {
          const nbKey = `${nb.row},${nb.col}`;
          const step = { row: nb.row, col: nb.col, direction: nb.direction };

          // Check direct arrival before teleporter jump
          if (nb.row === targetPos.row && nb.col === targetPos.col) {
            if (!visited.has(nbKey)) {
              parent.set(nbKey, { prevKey: currKey, step });
              return this._reconstructPath(parent, startPos, targetPos);
            }
          }

          // If stepping onto a known teleporter, effective landing cell is its linked destination
          let nextRow = nb.row;
          let nextCol = nb.col;
          const tpDest = kb.teleporterLinks.get(nbKey);
          if (tpDest) {
            nextRow = tpDest.row;
            nextCol = tpDest.col;
          }
          const nextKey = `${nextRow},${nextCol}`;

          if (visited.has(nextKey)) continue;
          visited.add(nextKey);
          parent.set(nextKey, { prevKey: currKey, step });

          if (nextRow === targetPos.row && nextCol === targetPos.col) {
            return this._reconstructPath(parent, startPos, targetPos);
          }

          queue.push({ row: nextRow, col: nextCol });
        }
      }

      return null;
    }

    _bfsToNearestFrontier(kb, startPos, options) {
      const startKey = `${startPos.row},${startPos.col}`;
      const queue = [{ row: startPos.row, col: startPos.col }];
      const visited = new Set([startKey]);
      const parent = new Map();

      while (queue.length > 0) {
        const curr = queue.shift();
        const currKey = `${curr.row},${curr.col}`;

        if (
          (curr.row !== startPos.row || curr.col !== startPos.col) &&
          this._hasUnknownNeighbor(kb, curr.row, curr.col)
        ) {
          return {
            target: { row: curr.row, col: curr.col },
            path: this._reconstructPath(parent, startPos, curr)
          };
        }

        for (const nb of this._orderedNeighbors(kb, curr.row, curr.col, options)) {
          const nbKey = `${nb.row},${nb.col}`;
          const step = { row: nb.row, col: nb.col, direction: nb.direction };

          let nextRow = nb.row;
          let nextCol = nb.col;
          const tpDest = kb.teleporterLinks.get(nbKey);
          if (tpDest) {
            nextRow = tpDest.row;
            nextCol = tpDest.col;
          }
          const nextKey = `${nextRow},${nextCol}`;

          if (visited.has(nextKey)) continue;
          visited.add(nextKey);
          parent.set(nextKey, { prevKey: currKey, step });
          queue.push({ row: nextRow, col: nextCol });
        }
      }

      return null;
    }

    _reconstructPath(parent, startPos, targetPos) {
      const startKey = `${startPos.row},${startPos.col}`;
      let currKey = `${targetPos.row},${targetPos.col}`;
      const path = [];

      while (currKey !== startKey) {
        const entry = parent.get(currKey);
        if (!entry) break;
        path.push(entry.step);
        currKey = entry.prevKey;
      }

      path.reverse();
      return path;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Planner };
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.Planner = Planner;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
