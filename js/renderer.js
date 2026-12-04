(function (root) {
  'use strict';

  const { CELL_TYPES } = root.MazeMind.Maze;

  class Renderer {
    constructor() {
      this.els = {
        mapsContainer: document.getElementById('mapsContainer'),
        knowledgeMapPanel: document.getElementById('knowledgeMapPanel'),
        actualMapPanel: document.getElementById('actualMapPanel'),
        knowledgeGrid: document.getElementById('knowledgeGrid'),
        actualGrid: document.getElementById('actualGrid'),
        knowledgeAgent: document.getElementById('knowledgeAgent'),
        actualAgent: document.getElementById('actualAgent'),
        planExplanation: document.getElementById('planExplanation'),
        statusBadge: document.getElementById('statusBadge'),
        completionBanner: document.getElementById('completionBanner'),
        reasoningLog: document.getElementById('reasoningLog'),
        logCount: document.getElementById('logCount'),
        statMoves: document.getElementById('statMoves'),
        statExplored: document.getElementById('statExplored'),
        statRules: document.getElementById('statRules'),
        statRevisited: document.getElementById('statRevisited'),
        statPosition: document.getElementById('statPosition'),
        statHazardHits: document.getElementById('statHazardHits'),
        kbInventory: document.getElementById('kbInventory'),
        kbExitPos: document.getElementById('kbExitPos'),
        kbDoorsSummary: document.getElementById('kbDoorsSummary'),
        kbSwitchLinks: document.getElementById('kbSwitchLinks'),
        kbTeleporters: document.getElementById('kbTeleporters'),
        kbHazards: document.getElementById('kbHazards'),
        kbCounts: document.getElementById('kbCounts'),
        kbVisitedCount: document.getElementById('kbVisitedCount'),
        kbVisitedList: document.getElementById('kbVisitedList'),
        kbWallsList: document.getElementById('kbWallsList'),
        rulesList: document.getElementById('rulesList')
      };

      this._renderedLogCount = 0;
      this._gridBuiltFor = null;
    }

    setViewMode(mode) {
      const { mapsContainer, knowledgeMapPanel, actualMapPanel } = this.els;
      mapsContainer.classList.remove('view-split', 'view-single');

      if (mode === 'knowledge') {
        mapsContainer.classList.add('view-single');
        knowledgeMapPanel.classList.remove('hidden');
        actualMapPanel.classList.add('hidden');
      } else if (mode === 'actual') {
        mapsContainer.classList.add('view-single');
        knowledgeMapPanel.classList.add('hidden');
        actualMapPanel.classList.remove('hidden');
      } else {
        mapsContainer.classList.add('view-split');
        knowledgeMapPanel.classList.remove('hidden');
        actualMapPanel.classList.remove('hidden');
      }
    }

    resetLogs() {
      this._renderedLogCount = 0;
      this.els.reasoningLog.innerHTML = '';
      this.els.logCount.textContent = '0 entries';
    }

    _updateCellSize(cols) {
      let px = 30;
      if (cols >= 21) px = 20;
      else if (cols >= 19) px = 22;
      else if (cols >= 15) px = 25;
      document.documentElement.style.setProperty('--cell-size', `${px}px`);
    }

    _ensureGrids(rows, cols) {
      const key = `${rows}x${cols}`;
      if (this._gridBuiltFor === key) return;
      this._gridBuiltFor = key;
      this._updateCellSize(cols);

      this._buildGrid(this.els.knowledgeGrid, rows, cols);
      this._buildGrid(this.els.actualGrid, rows, cols);
    }

    _buildGrid(gridEl, rows, cols) {
      gridEl.innerHTML = '';
      gridEl.style.gridTemplateColumns = `repeat(${cols}, var(--cell-size))`;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell = document.createElement('div');
          cell.className = 'cell cell-UNKNOWN';
          cell.dataset.row = r;
          cell.dataset.col = c;
          gridEl.appendChild(cell);
        }
      }
    }

    _renderCellContent(el, cellObj, isPotentialHazard = false) {
      const type = cellObj.type;
      let icon = '';
      let badge = '';

      if (type === CELL_TYPES.KEY) {
        icon = '🔑';
        badge = cellObj.id || 'A';
      } else if (type === CELL_TYPES.LOCKED_DOOR) {
        icon = '🔒';
        badge = cellObj.id || 'A';
      } else if (type === CELL_TYPES.OPEN_DOOR) {
        icon = '🔓';
        badge = cellObj.id || 'A';
      } else if (type === CELL_TYPES.SWITCH) {
        icon = '⚡';
        badge = cellObj.id || 'S1';
      } else if (type === CELL_TYPES.BARRIER) {
        icon = '🚧';
        badge = cellObj.id || 'B1';
      } else if (type === CELL_TYPES.OPEN_BARRIER) {
        icon = '🟩';
        badge = cellObj.id || 'B1';
      } else if (type === CELL_TYPES.TELEPORTER) {
        icon = '🌀';
        badge = cellObj.id || 'T1';
      } else if (type === CELL_TYPES.HAZARD) {
        icon = '☠';
      } else if (type === CELL_TYPES.EXIT) {
        icon = '🚩';
      } else if (isPotentialHazard) {
        icon = '⚠';
      }

      el.textContent = icon;
      if (badge) {
        const span = document.createElement('span');
        span.className = 'cell-id-badge';
        span.textContent = badge;
        el.appendChild(span);
      }
    }

    _positionAgentToken(tokenEl, pos) {
      tokenEl.style.transform = `translate(calc(${pos.col} * (var(--cell-size) + 1px)), calc(${pos.row} * (var(--cell-size) + 1px)))`;
    }

    render(agent, environment, isPaused = false) {
      const kbSnap = agent.kb.getSnapshot();
      const actualSnap = environment.getActualStateForDebug();
      const stats = agent.getStats();

      this._ensureGrids(kbSnap.rows, kbSnap.cols);

      const frontierSet = new Set(kbSnap.frontiers.map((p) => `${p.row},${p.col}`));
      const plannedSet = new Set((agent.currentPlan.path || []).map((step) => `${step.row},${step.col}`));
      const potentialHazardSet = new Set(kbSnap.potentialHazards.map((p) => `${p.row},${p.col}`));
      const confirmedHazardSet = new Set(kbSnap.confirmedHazards.map((p) => `${p.row},${p.col}`));

      // Knowledge Grid
      const kCells = this.els.knowledgeGrid.children;
      for (let r = 0; r < kbSnap.rows; r++) {
        for (let c = 0; c < kbSnap.cols; c++) {
          const idx = r * kbSnap.cols + c;
          const el = kCells[idx];
          const cellObj = kbSnap.map[r][c];
          const key = `${r},${c}`;
          const isPotHaz = potentialHazardSet.has(key);
          const isConfHaz = confirmedHazardSet.has(key);

          let cls = `cell cell-${isConfHaz ? CELL_TYPES.HAZARD : cellObj.type}`;
          if (agent.kb.isVisited(r, c)) cls += ' is-visited';
          if (frontierSet.has(key)) cls += ' is-frontier';
          if (plannedSet.has(key)) cls += ' is-planned';
          if (isPotHaz) cls += ' is-potential-hazard';

          el.className = cls;
          this._renderCellContent(el, cellObj, isPotHaz);
          el.title = `(${r},${c}) ${cellObj.type}${cellObj.id ? ' ' + cellObj.id : ''}${isPotHaz ? ' [SUSPECT HAZARD]' : ''}`;
        }
      }

      // Actual Grid
      const aCells = this.els.actualGrid.children;
      for (let r = 0; r < actualSnap.rows; r++) {
        for (let c = 0; c < actualSnap.cols; c++) {
          const idx = r * actualSnap.cols + c;
          const el = aCells[idx];
          const cellObj = actualSnap.grid[r][c];
          el.className = `cell cell-${cellObj.type}`;
          this._renderCellContent(el, cellObj, false);
          el.title = `(${r},${c}) ${cellObj.type}${cellObj.id ? ' ' + cellObj.id : ''}`;
        }
      }

      this._positionAgentToken(this.els.knowledgeAgent, stats.position);
      this._positionAgentToken(this.els.actualAgent, actualSnap.agentPos);

      // Plan & Status
      this.els.planExplanation.textContent = agent.currentPlan.explanation;

      const displayStatus = isPaused && stats.status === 'EXPLORING' ? 'PAUSED' : stats.status;
      this.els.statusBadge.textContent = displayStatus;
      this.els.statusBadge.className = `status-badge status-${displayStatus.toLowerCase()}`;

      if (stats.status === 'SOLVED') {
        this.els.completionBanner.className = 'completion-banner solved';
        this.els.completionBanner.textContent =
          `Exit reached at (${stats.position.row},${stats.position.col}) in ${stats.moves} moves! ` +
          `(${stats.rulesTriggered} rules fired, ${stats.cellsExplored}/${stats.totalCells} cells explored, ${stats.hazardHits} hazard hits)`;
      } else if (stats.status === 'STUCK') {
        this.els.completionBanner.className = 'completion-banner stuck';
        this.els.completionBanner.textContent =
          'Agent halted: no reachable exit or safe exploration target remains.';
      } else {
        this.els.completionBanner.className = 'completion-banner hidden';
      }

      // Stats
      this.els.statMoves.textContent = String(stats.moves);
      this.els.statExplored.textContent = `${stats.cellsExplored} / ${stats.totalCells}`;
      this.els.statRules.textContent = String(stats.rulesTriggered);
      this.els.statRevisited.textContent = String(stats.revisitedCells);
      this.els.statPosition.textContent = `(${stats.position.row}, ${stats.position.col})`;
      this.els.statHazardHits.textContent = String(stats.hazardHits);

      // Knowledge Base Panel
      if (kbSnap.inventory.length > 0) {
        this.els.kbInventory.textContent = kbSnap.inventory.join(', ');
        this.els.kbInventory.className = 'kb-val badge-has-key';
      } else {
        this.els.kbInventory.textContent = 'Empty';
        this.els.kbInventory.className = 'kb-val badge-empty';
      }

      this.els.kbExitPos.textContent = kbSnap.knownExitPos
        ? `(${kbSnap.knownExitPos.row}, ${kbSnap.knownExitPos.col})`
        : 'Unknown';

      if (kbSnap.knownDoors.length === 0) {
        this.els.kbDoorsSummary.textContent = 'None discovered';
      } else {
        this.els.kbDoorsSummary.textContent = kbSnap.knownDoors
          .map((d) => `${d.id}:${d.state}`)
          .join(', ');
      }

      if (kbSnap.switchBarrierLinks.length === 0 && kbSnap.knownSwitches.length === 0) {
        this.els.kbSwitchLinks.textContent = 'None discovered';
      } else if (kbSnap.switchBarrierLinks.length > 0) {
        this.els.kbSwitchLinks.textContent = kbSnap.switchBarrierLinks
          .map((l) => `${l.switchId}→${l.barrierId}(OPEN)`)
          .join(', ');
      } else {
        this.els.kbSwitchLinks.textContent = kbSnap.knownSwitches
          .map((s) => `${s.id}(${s.activated ? 'ON' : 'OFF'})`)
          .join(', ');
      }

      if (kbSnap.teleporterLinks.length === 0) {
        this.els.kbTeleporters.textContent = 'None discovered';
      } else {
        const seen = new Set();
        const parts = [];
        for (const tp of kbSnap.teleporterLinks) {
          if (!seen.has(tp.id)) {
            seen.add(tp.id);
            parts.push(`${tp.id}:(${tp.from.row},${tp.from.col})↔(${tp.to.row},${tp.to.col})`);
          }
        }
        this.els.kbTeleporters.textContent = parts.join(', ');
      }

      this.els.kbHazards.textContent = `${kbSnap.confirmedHazards.length} conf / ${kbSnap.potentialHazards.length} susp`;
      this.els.kbCounts.textContent = `${kbSnap.walls.length} / ${kbSnap.emptyCells.length} / ${kbSnap.frontiers.length}`;
      this.els.kbVisitedCount.textContent = String(kbSnap.visitedCount);

      this._renderChips(this.els.kbVisitedList, kbSnap.visited);
      this._renderChips(this.els.kbWallsList, kbSnap.walls);

      this._renderRules(stats.ruleBreakdown);
      this._appendLogs(agent.logs);
    }

    _renderChips(container, coords) {
      container.innerHTML = '';
      for (const pos of coords) {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.textContent = `(${pos.row},${pos.col})`;
        container.appendChild(chip);
      }
    }

    _renderRules(ruleDefs) {
      this.els.rulesList.innerHTML = '';
      for (const rule of ruleDefs) {
        const item = document.createElement('div');
        item.className = 'rule-item';
        item.innerHTML = `
          <div class="rule-top">
            <span class="rule-title">${rule.id}: ${rule.name}</span>
            <span class="rule-count">Fired: ${rule.count}</span>
          </div>
          <div class="rule-desc">${rule.ifThen}</div>
        `;
        this.els.rulesList.appendChild(item);
      }
    }

    _appendLogs(logs) {
      if (logs.length <= this._renderedLogCount) return;

      const frag = document.createDocumentFragment();
      for (let i = this._renderedLogCount; i < logs.length; i++) {
        const entry = logs[i];
        const row = document.createElement('div');
        row.className = 'log-entry';

        const tagClass = entry.tag === 'RULE FIRED' ? 'RULE' : entry.tag;
        row.innerHTML = `
          <span class="log-step">#${String(entry.step).padStart(2, '0')}</span>
          <span class="log-tag tag-${tagClass}">[${entry.tag}]</span>
          <span class="log-text"></span>
        `;
        row.querySelector('.log-text').textContent = entry.text;
        frag.appendChild(row);
      }

      this.els.reasoningLog.appendChild(frag);
      this._renderedLogCount = logs.length;
      this.els.logCount.textContent = `${logs.length} entries`;
      this.els.reasoningLog.scrollTop = this.els.reasoningLog.scrollHeight;
    }
  }

  root.MazeMind = root.MazeMind || {};
  root.MazeMind.Renderer = Renderer;
})(window);
