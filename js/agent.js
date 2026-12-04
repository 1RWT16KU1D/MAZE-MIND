(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const MazeMod = isNode ? require('./maze.js') : root.MazeMind.Maze;
  const { Perception } = isNode ? require('./perception.js') : root.MazeMind;
  const { KnowledgeBase } = isNode ? require('./knowledgeBase.js') : root.MazeMind;
  const { InferenceEngine } = isNode ? require('./inferenceEngine.js') : root.MazeMind;
  const { Planner } = isNode ? require('./planner.js') : root.MazeMind;

  const { CELL_TYPES, DIRECTIONS } = MazeMod;

  class MazeAgent {
    constructor(environment) {
      this.environment = environment;
      const { rows, cols } = environment.getDimensions();
      const startPos = environment.getStartPosition();

      this.position = { row: startPos.row, col: startPos.col };
      this.kb = new KnowledgeBase(rows, cols, startPos);
      this.perception = new Perception();
      this.inference = new InferenceEngine();
      this.planner = new Planner();

      this.status = 'READY'; // READY | EXPLORING | SOLVED | STUCK
      this.moves = 0;
      this.revisitedCells = 0;
      this.hazardHits = 0;
      this.maxMoves = rows * cols * 12;

      this.currentPlan = {
        targetType: 'NONE',
        target: null,
        path: [],
        explanation: 'Awaiting initial perception.'
      };
      this.logs = [];

      this._initialObserve();
    }

    _addLog(tag, text) {
      this.logs.push({
        step: this.moves,
        tag,
        text
      });
    }

    _syncObservationToKB(observation) {
      const logs = [];
      const { current, neighbors, clues } = observation;

      if (this.kb.getCellType(current.row, current.col) === CELL_TYPES.UNKNOWN) {
        this.kb.setCell(current.row, current.col, current.cell);
      }

      for (const dir of DIRECTIONS) {
        const nb = neighbors[dir.name];
        if (!nb) continue;

        if (!this.kb.isInside(nb.row, nb.col)) {
          continue;
        }

        const prevType = this.kb.getCellType(nb.row, nb.col);
        if (prevType === CELL_TYPES.UNKNOWN) {
          this.kb.setCell(nb.row, nb.col, nb.cell);
          const idSuffix = nb.cell && nb.cell.id ? ` (${nb.cell.id})` : '';
          logs.push({
            tag: 'OBSERVATION',
            text: `${dir.label} cell (${nb.row},${nb.col}) is ${nb.type}${idSuffix}.`
          });
        }
      }

      if (clues && clues.hazardNearby) {
        logs.push({
          tag: 'OBSERVATION',
          text: `Local danger clue perceived at (${observation.position.row},${observation.position.col}) — hazard nearby!`
        });
      }

      return logs;
    }

    _initialObserve() {
      const visitCount = this.kb.markVisited(this.position.row, this.position.col);
      const observation = this.perception.observe(this.environment);

      this._addLog('SYSTEM', `Agent initialized at (${this.position.row},${this.position.col}). Maze layout is unknown.`);

      const obsLogs = this._syncObservationToKB(observation);
      for (const entry of obsLogs) {
        this._addLog(entry.tag, entry.text);
      }

      const infResult = this.inference.evaluate(this.kb, {
        observation,
        moveOutcome: null,
        isRevisit: visitCount > 1
      });
      for (const entry of infResult.logs) {
        this._addLog(entry.tag, entry.text);
      }

      this.currentPlan = this.planner.plan(this.kb, this.position);
      this._addLog('PLANNING', this.currentPlan.explanation);
    }

    /**
     * Executes one complete AI decision & action cycle:
     * Plan -> Act -> Observe -> Update KB -> Infer -> Re-plan.
     */
    step() {
      if (this.status === 'SOLVED' || this.status === 'STUCK') {
        return { done: true, status: this.status };
      }

      if (this.moves >= this.maxMoves) {
        this.status = 'STUCK';
        this._addLog('SYSTEM', `Safety limit (${this.maxMoves} moves) reached. Halting to prevent infinite loop.`);
        return { done: true, status: this.status };
      }

      this.status = 'EXPLORING';

      this.currentPlan = this.planner.plan(this.kb, this.position);
      if (!this.currentPlan.path || this.currentPlan.path.length === 0) {
        this.status = 'STUCK';
        this._addLog('PLANNING', this.currentPlan.explanation);
        this._addLog('SYSTEM', 'No valid exploration target remains. Agent halted.');
        return { done: true, status: this.status };
      }

      const nextStep = this.currentPlan.path[0];
      this._addLog('ACTION', `Moving ${nextStep.direction.label} toward (${nextStep.row},${nextStep.col}).`);

      // 1. Execute action in Environment
      const moveOutcome = this.environment.attemptMove(nextStep.direction.name);

      if (!moveOutcome.success) {
        if (moveOutcome.reason === 'HAZARD') {
          this.hazardHits++;
          this.moves++;
          this._addLog('ACTION', `Stepped onto hidden HAZARD at (${moveOutcome.targetPos.row},${moveOutcome.targetPos.col}) — retreated to (${this.position.row},${this.position.col}).`);
        }

        const observation = this.perception.observe(this.environment);
        this._syncObservationToKB(observation);
        const infResult = this.inference.evaluate(this.kb, {
          observation,
          moveOutcome,
          isRevisit: false
        });
        for (const entry of infResult.logs) {
          this._addLog(entry.tag, entry.text);
        }
        this.currentPlan = this.planner.plan(this.kb, this.position);
        this._addLog('PLANNING', this.currentPlan.explanation);
        return { done: false, status: this.status };
      }

      // 2. Update position & stats
      this.moves++;
      this.position = { row: moveOutcome.position.row, col: moveOutcome.position.col };

      const visitCount = this.kb.markVisited(this.position.row, this.position.col);
      const isRevisit = visitCount > 1;
      if (isRevisit) {
        this.revisitedCells++;
      }

      // 3. Observe new surroundings
      const observation = this.perception.observe(this.environment);
      const obsLogs = this._syncObservationToKB(observation);
      for (const entry of obsLogs) {
        this._addLog(entry.tag, entry.text);
      }

      // 4. Trigger Inference Engine
      const infResult = this.inference.evaluate(this.kb, {
        observation,
        moveOutcome,
        isRevisit
      });
      for (const entry of infResult.logs) {
        this._addLog(entry.tag, entry.text);
      }

      // 5. Check completion
      if (moveOutcome.completed) {
        this.status = 'SOLVED';
        this.currentPlan = {
          targetType: 'EXIT',
          target: { ...this.position },
          path: [],
          explanation: `Exit reached at (${this.position.row},${this.position.col}) in ${this.moves} moves!`
        };
        this._addLog('SYSTEM', `SUCCESS: Agent reached the EXIT at (${this.position.row},${this.position.col}) in ${this.moves} moves!`);
        return { done: true, status: this.status };
      }

      // 6. Recalculate plan for next step
      this.currentPlan = this.planner.plan(this.kb, this.position);
      this._addLog('PLANNING', this.currentPlan.explanation);

      return { done: false, status: this.status };
    }

    getStats() {
      return {
        moves: this.moves,
        cellsExplored: this.kb.getExploredCount(),
        totalCells: this.kb.rows * this.kb.cols,
        rulesTriggered: this.inference.totalActivations,
        ruleBreakdown: this.inference.getRuleDefinitions(),
        revisitedCells: this.revisitedCells,
        hazardHits: this.hazardHits,
        position: { ...this.position },
        status: this.status
      };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MazeAgent };
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.MazeAgent = MazeAgent;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
