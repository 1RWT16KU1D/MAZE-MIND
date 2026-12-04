(function (root) {
  'use strict';

  const MazeMod = (typeof module !== 'undefined' && module.exports)
    ? require('./maze.js')
    : root.MazeMind.Maze;

  const { CELL_TYPES, DIRECTIONS, makeCell } = MazeMod;

  class InferenceEngine {
    constructor() {
      this.totalActivations = 0;
      this.ruleCounts = {};
      this.rules = this._buildRules();
      for (const r of this.rules) {
        this.ruleCounts[r.id] = 0;
      }
    }

    reset() {
      this.totalActivations = 0;
      for (const key of Object.keys(this.ruleCounts)) {
        this.ruleCounts[key] = 0;
      }
    }

    getRuleDefinitions() {
      return this.rules.map((r) => ({
        id: r.id,
        name: r.name,
        ifThen: r.ifThen,
        count: this.ruleCounts[r.id] || 0
      }));
    }

    _hasEvent(moveOutcome, eventType) {
      if (!moveOutcome || !Array.isArray(moveOutcome.events)) return null;
      return moveOutcome.events.find((e) => e.type === eventType) || null;
    }

    _buildRules() {
      return [
        {
          id: 'RULE_1',
          name: 'Wall Prohibition',
          ifThen: 'IF adjacent cell is observed as WALL THEN mark cell as WALL and prohibit movement into it.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const { observation } = context;
            if (!observation) return { firedCount, logs };

            for (const dir of DIRECTIONS) {
              const nb = observation.neighbors[dir.name];
              if (nb && nb.type === CELL_TYPES.WALL) {
                const alreadyProhibited = kb.isProhibited(nb.row, nb.col);
                const wasWall = kb.getCellType(nb.row, nb.col) === CELL_TYPES.WALL;
                if (!alreadyProhibited || !wasWall) {
                  if (kb.isInside(nb.row, nb.col)) {
                    kb.setCell(nb.row, nb.col, makeCell(CELL_TYPES.WALL));
                    kb.addFact(`Position (${nb.row},${nb.col}) is a WALL.`);
                    logs.push({ tag: 'FACT', text: `Position (${nb.row},${nb.col}) is confirmed to be blocked.` });
                  }
                  kb.prohibitCell(nb.row, nb.col);
                  firedCount++;
                  logs.push({
                    tag: 'RULE FIRED',
                    text: `RULE 1 (Wall Prohibition): ${dir.label} cell (${nb.row},${nb.col}) is a WALL — movement prohibited.`
                  });
                }
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_2',
          name: 'Key Acquisition',
          ifThen: 'IF agent enters a KEY cell THEN acquire that specific key ID into inventory.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const { moveOutcome } = context;
            const keyEv = this._hasEvent(moveOutcome, 'KEY_COLLECTED');
            if (keyEv) {
              const keyId = keyEv.keyId || 'A';
              if (!kb.acquiredKeys.has(keyId)) {
                kb.acquiredKeys.add(keyId);
                const label = `KEY_${keyId}`;
                if (!kb.inventory.includes(label)) {
                  kb.inventory.push(label);
                }
                kb.knownKeys.delete(keyId);
                kb.setCell(keyEv.pos.row, keyEv.pos.col, makeCell(CELL_TYPES.EMPTY));
                kb.addFact(`Collected ${label} at (${keyEv.pos.row},${keyEv.pos.col}).`);
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 2 (Key Acquisition): Acquired ${label} at (${keyEv.pos.row},${keyEv.pos.col}).`
                });
                logs.push({ tag: 'FACT', text: `Inventory updated: [${kb.inventory.join(', ')}].` });
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_7',
          name: 'Locked Door Barrier',
          ifThen: 'IF adjacent cell is LOCKED_DOOR(id) AND matching KEY(id) is missing THEN prohibit movement.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const { observation } = context;
            if (!observation) return { firedCount, logs };

            for (const dir of DIRECTIONS) {
              const nb = observation.neighbors[dir.name];
              if (nb && nb.type === CELL_TYPES.LOCKED_DOOR) {
                const doorId = nb.cell.id || 'A';
                if (!kb.acquiredKeys.has(doorId) && !kb.isProhibited(nb.row, nb.col)) {
                  kb.setCell(nb.row, nb.col, nb.cell);
                  kb.prohibitCell(nb.row, nb.col);
                  kb.addFact(`Locked Door "${doorId}" at (${nb.row},${nb.col}) requires KEY_${doorId}.`);
                  firedCount++;
                  logs.push({
                    tag: 'RULE FIRED',
                    text: `RULE 7 (Locked Door Barrier): Door "${doorId}" at (${nb.row},${nb.col}) is locked — KEY_${doorId} missing.`
                  });
                }
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_3',
          name: 'Door Unlock Inference',
          ifThen: 'IF agent holds KEY(id) AND knows LOCKED_DOOR(id) THEN infer door can be unlocked.',
          apply: (kb) => {
            const logs = [];
            let firedCount = 0;
            for (const [doorId, doorInfo] of kb.knownDoors.entries()) {
              if (
                kb.acquiredKeys.has(doorId) &&
                !kb.openDoors.has(doorId) &&
                !kb.unlockableDoors.has(doorId)
              ) {
                kb.unlockableDoors.add(doorId);
                doorInfo.state = 'UNLOCKABLE';
                kb.prohibitedCells.delete(`${doorInfo.row},${doorInfo.col}`);
                kb.addFact(`Inferred Door "${doorId}" at (${doorInfo.row},${doorInfo.col}) can now be unlocked.`);
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 3 (Door Unlock Inference): Holds KEY_${doorId} — Door "${doorId}" at (${doorInfo.row},${doorInfo.col}) can be unlocked.`
                });
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_4',
          name: 'Door State Update',
          ifThen: 'IF agent opens LOCKED_DOOR(id) THEN update door state to OPEN.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const openEv = this._hasEvent(context.moveOutcome, 'DOOR_OPENED');
            if (openEv) {
              const doorId = openEv.doorId || 'A';
              if (!kb.openDoors.has(doorId)) {
                kb.openDoors.add(doorId);
                kb.setCell(openEv.pos.row, openEv.pos.col, makeCell(CELL_TYPES.OPEN_DOOR, { id: doorId }));
                kb.addFact(`Door "${doorId}" at (${openEv.pos.row},${openEv.pos.col}) is now OPEN.`);
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 4 (Door State Update): Door "${doorId}" at (${openEv.pos.row},${openEv.pos.col}) is now OPEN.`
                });
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_8',
          name: 'Switch Activation & Barrier Inference',
          ifThen: 'IF switch S is activated THEN record S->Barrier link and update associated barrier state to OPEN.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const swEv = this._hasEvent(context.moveOutcome, 'SWITCH_ACTIVATED');
            if (swEv) {
              const { switchId, targetId, pos } = swEv;
              kb.switchBarrierLinks.set(switchId, targetId);
              kb.openBarriers.add(targetId);
              kb.knownSwitches.set(switchId, {
                row: pos.row,
                col: pos.col,
                activated: true,
                targetId
              });

              const knownList = kb.knownBarriers.get(targetId) || [];
              for (const bPos of knownList) {
                kb.prohibitedCells.delete(`${bPos.row},${bPos.col}`);
                kb.setCell(bPos.row, bPos.col, makeCell(CELL_TYPES.OPEN_BARRIER, { id: targetId }));
              }

              kb.addFact(`Switch "${switchId}" activated -> Barrier "${targetId}" is now OPEN.`);
              firedCount++;
              logs.push({
                tag: 'RULE FIRED',
                text: `RULE 8 (Switch Activation): Switch "${switchId}" at (${pos.row},${pos.col}) opened Barrier "${targetId}".`
              });
              logs.push({
                tag: 'INFERENCE',
                text: `Relationship discovered: ${switchId} -> ${targetId} (Barrier "${targetId}" is now passable).`
              });
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_9',
          name: 'Remote Barrier Blockade',
          ifThen: 'IF adjacent cell is closed BARRIER(id) THEN prohibit movement until its switch is activated.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const { observation } = context;
            if (!observation) return { firedCount, logs };

            for (const dir of DIRECTIONS) {
              const nb = observation.neighbors[dir.name];
              if (nb && nb.type === CELL_TYPES.BARRIER) {
                const bId = nb.cell.id || 'B1';
                if (!kb.openBarriers.has(bId) && !kb.isProhibited(nb.row, nb.col)) {
                  kb.setCell(nb.row, nb.col, nb.cell);
                  kb.prohibitCell(nb.row, nb.col);
                  kb.addFact(`Closed Barrier "${bId}" at (${nb.row},${nb.col}); requires activating its switch.`);
                  firedCount++;
                  logs.push({
                    tag: 'RULE FIRED',
                    text: `RULE 9 (Remote Barrier Blockade): Barrier "${bId}" at (${nb.row},${nb.col}) is closed — movement prohibited.`
                  });
                }
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_10',
          name: 'Teleporter Connection Discovery',
          ifThen: 'IF teleporter is entered and destination is observed THEN record bidirectional teleporter link.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const tpEv = this._hasEvent(context.moveOutcome, 'TELEPORTED');
            if (tpEv) {
              const { teleporterId, from, to } = tpEv;
              const fromKey = `${from.row},${from.col}`;
              const toKey = `${to.row},${to.col}`;
              const alreadyKnown = kb.teleporterLinks.has(fromKey);

              kb.setCell(from.row, from.col, makeCell(CELL_TYPES.TELEPORTER, { id: teleporterId }));
              kb.setCell(to.row, to.col, makeCell(CELL_TYPES.TELEPORTER, { id: teleporterId }));
              kb.teleporterLinks.set(fromKey, { row: to.row, col: to.col, id: teleporterId });
              kb.teleporterLinks.set(toKey, { row: from.row, col: from.col, id: teleporterId });

              if (!alreadyKnown) {
                kb.addFact(`Teleporter "${teleporterId}" links (${from.row},${from.col}) <-> (${to.row},${to.col}).`);
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 10 (Teleporter Discovery): "${teleporterId}" transported agent from (${from.row},${from.col}) to (${to.row},${to.col}).`
                });
                logs.push({
                  tag: 'INFERENCE',
                  text: `Teleporter link (${from.row},${from.col}) <-> (${to.row},${to.col}) added to planner graph.`
                });
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_11',
          name: 'Hazard Clue & Safe Cell Inference',
          ifThen: 'IF local danger clue is absent THEN mark neighbors safe; IF present THEN mark unconfirmed neighbors as potential hazards.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const { observation } = context;
            if (!observation || !observation.clues) return { firedCount, logs };

            const posKey = `${observation.position.row},${observation.position.col}`;
            if (!observation.clues.hazardNearby) {
              for (const dir of DIRECTIONS) {
                const nb = observation.neighbors[dir.name];
                if (!nb || !kb.isInside(nb.row, nb.col)) continue;
                if (nb.type === CELL_TYPES.WALL) continue;
                const key = `${nb.row},${nb.col}`;
                kb.confirmedSafe.add(key);
                if (kb.potentialHazards.has(key)) {
                  kb.potentialHazards.delete(key);
                  firedCount++;
                  logs.push({
                    tag: 'RULE FIRED',
                    text: `RULE 11 (Safe Inference): No danger clue at (${observation.position.row},${observation.position.col}) — (${nb.row},${nb.col}) cleared as safe.`
                  });
                }
              }
            } else {
              const firstTimeHere = !kb.dangerClueCells.has(posKey);
              kb.dangerClueCells.add(posKey);
              const flagged = [];
              for (const dir of DIRECTIONS) {
                const nb = observation.neighbors[dir.name];
                if (!nb || !kb.isInside(nb.row, nb.col)) continue;
                if (nb.type === CELL_TYPES.WALL) continue;
                const key = `${nb.row},${nb.col}`;
                if (!kb.confirmedSafe.has(key) && !kb.confirmedHazards.has(key)) {
                  if (!kb.potentialHazards.has(key)) {
                    kb.potentialHazards.add(key);
                    flagged.push(`(${nb.row},${nb.col})`);
                  }
                }
              }
              if (firstTimeHere && flagged.length > 0) {
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 11 (Hazard Clue): Danger clue perceived at (${observation.position.row},${observation.position.col}) — potential hazards: ${flagged.join(', ')}.`
                });
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_12',
          name: 'Confirmed Hazard Deduction',
          ifThen: 'IF a danger-clue cell has only one non-safe/non-wall neighbor THEN deduce it is a CONFIRMED HAZARD.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;

            const hazEv = this._hasEvent(context.moveOutcome, 'HAZARD_HIT');
            if (hazEv) {
              const key = `${hazEv.pos.row},${hazEv.pos.col}`;
              if (!kb.confirmedHazards.has(key)) {
                kb.confirmedHazards.add(key);
                kb.potentialHazards.delete(key);
                kb.setCell(hazEv.pos.row, hazEv.pos.col, makeCell(CELL_TYPES.HAZARD));
                kb.prohibitCell(hazEv.pos.row, hazEv.pos.col);
                kb.addFact(`Confirmed HAZARD encountered at (${hazEv.pos.row},${hazEv.pos.col}).`);
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 12 (Confirmed Hazard): Hazard encountered at (${hazEv.pos.row},${hazEv.pos.col}) — permanently prohibited.`
                });
              }
            }

            // Deductive elimination across all danger-clue cells
            for (const clueKey of kb.dangerClueCells) {
              const [cr, cc] = clueKey.split(',').map(Number);
              const suspects = [];
              let alreadyHasConfirmed = false;

              for (const dir of DIRECTIONS) {
                const nr = cr + dir.dr;
                const nc = cc + dir.dc;
                if (!kb.isInside(nr, nc)) continue;
                const nKey = `${nr},${nc}`;
                if (kb.confirmedHazards.has(nKey)) {
                  alreadyHasConfirmed = true;
                  break;
                }
                const cellType = kb.getCellType(nr, nc);
                if (cellType !== CELL_TYPES.WALL && !kb.confirmedSafe.has(nKey)) {
                  suspects.push({ row: nr, col: nc, key: nKey });
                }
              }

              if (!alreadyHasConfirmed && suspects.length === 1) {
                const target = suspects[0];
                kb.confirmedHazards.add(target.key);
                kb.potentialHazards.delete(target.key);
                kb.setCell(target.row, target.col, makeCell(CELL_TYPES.HAZARD));
                kb.prohibitCell(target.row, target.col);
                kb.addFact(`Deduced CONFIRMED HAZARD at (${target.row},${target.col}) from clue at (${cr},${cc}).`);
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 12 (Confirmed Hazard Deduction): Only (${target.row},${target.col}) can explain danger clue at (${cr},${cc}) — marked CONFIRMED HAZARD.`
                });
              }
            }

            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_5',
          name: 'Exit Goal Identification',
          ifThen: 'IF a cell is observed as EXIT THEN mark exit location as known goal.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const { observation } = context;
            if (!observation) return { firedCount, logs };

            const candidates = [observation.current, ...Object.values(observation.neighbors)];
            for (const cellInfo of candidates) {
              if (cellInfo.type === CELL_TYPES.EXIT && !kb.knownExitPos) {
                kb.setCell(cellInfo.row, cellInfo.col, makeCell(CELL_TYPES.EXIT));
                kb.knownExitPos = { row: cellInfo.row, col: cellInfo.col };
                kb.addFact(`Exit discovered at (${cellInfo.row},${cellInfo.col}).`);
                firedCount++;
                logs.push({
                  tag: 'RULE FIRED',
                  text: `RULE 5 (Exit Goal Identification): EXIT observed at (${cellInfo.row},${cellInfo.col}) — marked as known goal.`
                });
              }
            }
            return { firedCount, logs };
          }
        },
        {
          id: 'RULE_6',
          name: 'Visited Memory',
          ifThen: 'IF a cell has already been visited THEN record revisit and prioritize unvisited frontiers.',
          apply: (kb, context) => {
            const logs = [];
            let firedCount = 0;
            const { observation, isRevisit } = context;
            if (observation && isRevisit) {
              const { row, col } = observation.position;
              const visits = kb.getVisitCount(row, col);
              kb.addFact(`Cell (${row},${col}) revisited (${visits} times).`);
              firedCount++;
              logs.push({
                tag: 'RULE FIRED',
                text: `RULE 6 (Visited Memory): Cell (${row},${col}) revisited (count: ${visits}) — prioritizing unvisited frontiers.`
              });
            }
            return { firedCount, logs };
          }
        }
      ];
    }

    evaluate(kb, context) {
      const allLogs = [];
      let cycleActivations = 0;

      for (const rule of this.rules) {
        const result = rule.apply(kb, context);
        if (result.firedCount > 0) {
          this.ruleCounts[rule.id] += result.firedCount;
          this.totalActivations += result.firedCount;
          cycleActivations += result.firedCount;
          allLogs.push(...result.logs);
        }
      }

      return {
        cycleActivations,
        totalActivations: this.totalActivations,
        logs: allLogs
      };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { InferenceEngine };
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.InferenceEngine = InferenceEngine;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
