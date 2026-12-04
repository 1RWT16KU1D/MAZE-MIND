(function (root) {
  'use strict';

  const {
    Maze,
    Generator,
    Environment,
    MazeAgent,
    MazeEditor,
    Renderer
  } = root.MazeMind;

  const { CELL_TYPES } = Maze;

  const EDITOR_TOOLS = [
    { id: 'WALL', label: 'Wall', icon: '⬛', type: CELL_TYPES.WALL },
    { id: 'EMPTY', label: 'Corridor', icon: '⬜', type: CELL_TYPES.EMPTY },
    { id: 'ERASER', label: 'Eraser', icon: '🧹', type: 'ERASER' },
    { id: 'START', label: 'Start (S)', icon: '🤖', type: 'START' },
    { id: 'EXIT', label: 'Exit (E)', icon: '🚩', type: CELL_TYPES.EXIT },
    { id: 'KEY_A', label: 'Key A', icon: '🔑A', type: CELL_TYPES.KEY, extra: { id: 'A' } },
    { id: 'DOOR_A', label: 'Door A', icon: '🔒A', type: CELL_TYPES.LOCKED_DOOR, extra: { id: 'A' } },
    { id: 'KEY_B', label: 'Key B', icon: '🔑B', type: CELL_TYPES.KEY, extra: { id: 'B' } },
    { id: 'DOOR_B', label: 'Door B', icon: '🔒B', type: CELL_TYPES.LOCKED_DOOR, extra: { id: 'B' } },
    { id: 'SWITCH_1', label: 'Switch S1', icon: '⚡S1', type: CELL_TYPES.SWITCH, extra: { id: 'S1', targetId: 'B1', activated: false } },
    { id: 'BARRIER_1', label: 'Barrier B1', icon: '🚧B1', type: CELL_TYPES.BARRIER, extra: { id: 'B1', open: false } },
    { id: 'TP_1', label: 'Teleporter T1', icon: '🌀T1', type: CELL_TYPES.TELEPORTER, extra: { id: 'T1' } },
    { id: 'HAZARD', label: 'Hazard', icon: '☠', type: CELL_TYPES.HAZARD }
  ];

  class MazeMindApp {
    constructor() {
      this.renderer = new Renderer();
      this.editor = new MazeEditor(11);
      this.selectedTool = EDITOR_TOOLS[0];
      this.isPainting = false;

      this.mode = 'scenarios'; // scenarios | random | editor
      this.currentMazeData = null;
      this.testingCustomMaze = false;

      this.environment = null;
      this.agent = null;
      this.timerId = null;
      this.isRunning = false;
      this.isPaused = false;
      this.speedMs = 180;

      this._cacheElements();
      this._bindEvents();
      this._buildEditorPalette();
      this._refreshSavedList();
      this._loadScenario('classic');
    }

    _cacheElements() {
      this.els = {
        navBtns: document.querySelectorAll('.nav-btn'),
        barScenarios: document.getElementById('barScenarios'),
        barRandom: document.getElementById('barRandom'),
        editorView: document.getElementById('editorView'),
        dashboardView: document.getElementById('dashboardView'),

        scenarioSelect: document.getElementById('scenarioSelect'),
        scenarioDesc: document.getElementById('scenarioDesc'),
        viewModeSelect: document.getElementById('viewModeSelect'),

        genSizeSelect: document.getElementById('genSizeSelect'),
        genDiffSelect: document.getElementById('genDiffSelect'),
        genSeedInput: document.getElementById('genSeedInput'),
        btnGenerate: document.getElementById('btnGenerate'),
        btnRandomStartAI: document.getElementById('btnRandomStartAI'),

        btnStart: document.getElementById('btnStart'),
        btnPause: document.getElementById('btnPause'),
        btnStep: document.getElementById('btnStep'),
        btnReset: document.getElementById('btnReset'),
        btnBackToEditor: document.getElementById('btnBackToEditor'),
        speedSlider: document.getElementById('speedSlider'),
        speedValue: document.getElementById('speedValue'),

        editorPalette: document.getElementById('editorPalette'),
        editorGrid: document.getElementById('editorGrid'),
        editorValidationBox: document.getElementById('editorValidationBox'),
        btnEdUndo: document.getElementById('btnEdUndo'),
        btnEdRedo: document.getElementById('btnEdRedo'),
        btnEdClear: document.getElementById('btnEdClear'),
        edSizeSelect: document.getElementById('edSizeSelect'),
        edSaveName: document.getElementById('edSaveName'),
        btnEdSave: document.getElementById('btnEdSave'),
        edLoadSelect: document.getElementById('edLoadSelect'),
        btnEdLoad: document.getElementById('btnEdLoad'),
        btnEdExport: document.getElementById('btnEdExport'),
        edImportInput: document.getElementById('edImportInput'),
        btnEdTestAI: document.getElementById('btnEdTestAI')
      };
    }

    _bindEvents() {
      // Navigation
      this.els.navBtns.forEach((btn) => {
        btn.addEventListener('click', () => this.switchMode(btn.dataset.mode));
      });

      // Scenarios
      this.els.scenarioSelect.addEventListener('change', (e) => {
        this._loadScenario(e.target.value);
      });

      // View mode
      this.els.viewModeSelect.addEventListener('change', (e) => {
        this.renderer.setViewMode(e.target.value);
      });

      // Random Maze Generator
      this.els.btnGenerate.addEventListener('click', () => this._generateRandomMaze(false));
      this.els.btnRandomStartAI.addEventListener('click', () => this._generateRandomMaze(true));

      // AI Controls
      this.els.btnStart.addEventListener('click', () => this.start());
      this.els.btnPause.addEventListener('click', () => this.pause());
      this.els.btnStep.addEventListener('click', () => this.stepOnce());
      this.els.btnReset.addEventListener('click', () => this.resetSimulation());
      this.els.btnBackToEditor.addEventListener('click', () => this.switchMode('editor'));

      this.els.speedSlider.addEventListener('input', (e) => {
        this.speedMs = Number(e.target.value);
        this.els.speedValue.textContent = `${this.speedMs} ms`;
        if (this.isRunning) {
          this._stopTimer();
          this._startTimer();
        }
      });

      // Editor Controls
      this.els.btnEdUndo.addEventListener('click', () => {
        this.editor.undo();
        this._renderEditor();
      });
      this.els.btnEdRedo.addEventListener('click', () => {
        this.editor.redo();
        this._renderEditor();
      });
      this.els.btnEdClear.addEventListener('click', () => {
        this.editor.clearMaze();
        this._renderEditor();
      });
      this.els.edSizeSelect.addEventListener('change', (e) => {
        this.editor.setSize(Number(e.target.value));
        this._renderEditor();
      });
      this.els.btnEdSave.addEventListener('click', () => {
        const name = this.editor.saveToStorage(this.els.edSaveName.value);
        this._refreshSavedList(name);
      });
      this.els.btnEdLoad.addEventListener('click', () => {
        const name = this.els.edLoadSelect.value;
        if (!name) return;
        this.editor.loadFromStorage(name);
        this.els.edSizeSelect.value = String(this.editor.size);
        this._renderEditor();
      });
      this.els.btnEdExport.addEventListener('click', () => {
        const json = this.editor.toJSON(this.els.edSaveName.value || 'custom-maze');
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(this.els.edSaveName.value || 'custom-maze').replace(/\s+/g, '_')}.json`;
        a.click();
        URL.revokeObjectURL(url);
      });
      this.els.edImportInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            this.editor.fromJSON(reader.result);
            this.els.edSizeSelect.value = String(this.editor.size);
            this._renderEditor();
          } catch (err) {
            alert(`Import failed: ${err.message}`);
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      });
      this.els.btnEdTestAI.addEventListener('click', () => {
        const validation = this.editor.validate();
        this._renderEditorValidation(validation);
        if (!validation.valid) return;

        this.testingCustomMaze = true;
        this.currentMazeData = this.editor.toMazeData(this.els.edSaveName.value || 'Custom Maze');
        this.els.btnBackToEditor.classList.remove('hidden');
        this.els.editorView.classList.add('hidden');
        this.els.dashboardView.classList.remove('hidden');
        this.resetSimulation();
        this.start();
      });

      document.addEventListener('mouseup', () => {
        this.isPainting = false;
      });
    }

    switchMode(newMode) {
      this.pause();
      this.mode = newMode;
      this.testingCustomMaze = false;
      this.els.btnBackToEditor.classList.add('hidden');

      this.els.navBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === newMode));
      this.els.barScenarios.classList.toggle('hidden', newMode !== 'scenarios');
      this.els.barRandom.classList.toggle('hidden', newMode !== 'random');
      this.els.editorView.classList.toggle('hidden', newMode !== 'editor');
      this.els.dashboardView.classList.toggle('hidden', newMode === 'editor');

      if (newMode === 'scenarios') {
        this._loadScenario(this.els.scenarioSelect.value);
      } else if (newMode === 'random') {
        this._generateRandomMaze(false);
      } else if (newMode === 'editor') {
        this._renderEditor();
      }
    }

    _loadScenario(scenarioId) {
      this.currentMazeData = Maze.getScenario(scenarioId);
      this.els.scenarioDesc.textContent = this.currentMazeData.description;
      this.resetSimulation();
    }

    _generateRandomMaze(autoStart = false) {
      const size = Number(this.els.genSizeSelect.value);
      const difficulty = this.els.genDiffSelect.value;
      const seed = this.els.genSeedInput.value;

      const generated = Generator.generateMaze({ size, difficulty, seed });
      this.els.genSeedInput.value = generated.seed;
      this.currentMazeData = generated;
      this.resetSimulation();
      if (autoStart) {
        this.start();
      }
    }

    resetSimulation() {
      this._stopTimer();
      this.isRunning = false;
      this.isPaused = false;
      if (!this.currentMazeData) return;

      this.environment = new Environment(this.currentMazeData);
      this.agent = new MazeAgent(this.environment);

      this.renderer.resetLogs();
      this.renderer.render(this.agent, this.environment, false);
      this._updateButtons();
    }

    start() {
      if (!this.agent || this.agent.status === 'SOLVED' || this.agent.status === 'STUCK') return;
      this.isRunning = true;
      this.isPaused = false;
      this._updateButtons();
      this._startTimer();
    }

    pause() {
      this._stopTimer();
      this.isRunning = false;
      this.isPaused = true;
      if (this.agent && this.environment) {
        this.renderer.render(this.agent, this.environment, true);
      }
      this._updateButtons();
    }

    stepOnce() {
      if (this.isRunning) this.pause();
      if (!this.agent) return;
      const res = this.agent.step();
      this.renderer.render(this.agent, this.environment, this.isPaused);
      if (res.done) {
        this._stopTimer();
        this.isRunning = false;
        this.isPaused = false;
      }
      this._updateButtons();
    }

    _startTimer() {
      this._stopTimer();
      this.timerId = setInterval(() => {
        const res = this.agent.step();
        this.renderer.render(this.agent, this.environment, false);
        if (res.done) {
          this._stopTimer();
          this.isRunning = false;
          this.isPaused = false;
          this._updateButtons();
        }
      }, this.speedMs);
    }

    _stopTimer() {
      if (this.timerId !== null) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
    }

    _updateButtons() {
      if (!this.agent) return;
      const done = this.agent.status === 'SOLVED' || this.agent.status === 'STUCK';
      this.els.btnStart.disabled = this.isRunning || done;
      this.els.btnPause.disabled = !this.isRunning;
      this.els.btnStep.disabled = done;
    }

    // --- Editor UI ---
    _buildEditorPalette() {
      this.els.editorPalette.innerHTML = '';
      for (const tool of EDITOR_TOOLS) {
        const btn = document.createElement('button');
        btn.className = `palette-btn${tool.id === this.selectedTool.id ? ' active' : ''}`;
        btn.innerHTML = `<span>${tool.icon}</span><span>${tool.label}</span>`;
        btn.addEventListener('click', () => {
          this.selectedTool = tool;
          this._buildEditorPalette();
        });
        this.els.editorPalette.appendChild(btn);
      }
    }

    _refreshSavedList(selectedName = '') {
      const saved = MazeEditor.listSaved();
      this.els.edLoadSelect.innerHTML = '<option value="">-- Load saved maze --</option>';
      for (const name of Object.keys(saved)) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        if (name === selectedName) opt.selected = true;
        this.els.edLoadSelect.appendChild(opt);
      }
    }

    _renderEditor() {
      const size = this.editor.size;
      this.renderer._updateCellSize(size);
      const gridEl = this.els.editorGrid;
      gridEl.innerHTML = '';
      gridEl.style.gridTemplateColumns = `repeat(${size}, var(--cell-size))`;

      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          const cellObj = this.editor.grid[r][c];
          const isStart = this.editor.startPos.row === r && this.editor.startPos.col === c;
          const el = document.createElement('div');
          el.className = `cell cell-${cellObj.type}${isStart ? ' is-start' : ''}`;
          if (isStart) {
            el.textContent = '🤖';
          } else {
            this.renderer._renderCellContent(el, cellObj, false);
          }

          el.addEventListener('mousedown', (e) => {
            e.preventDefault();
            this.isPainting = true;
            if (this.editor.placeTile(r, c, this.selectedTool, true)) {
              this._renderEditor();
            }
          });
          el.addEventListener('mouseenter', () => {
            if (!this.isPainting) return;
            if (this.editor.placeTile(r, c, this.selectedTool, false)) {
              this._renderEditor();
            }
          });

          gridEl.appendChild(el);
        }
      }

      this._renderEditorValidation(this.editor.validate());
    }

    _renderEditorValidation(result) {
      const box = this.els.editorValidationBox;
      if (result.valid) {
        const warnText = result.warnings.length > 0 ? ` (Warnings: ${result.warnings.join('; ')})` : '';
        box.className = 'validation-box valid';
        box.textContent = `Valid & Solvable (Optimal path: ${result.shortestPathLength} steps)${warnText}`;
      } else {
        box.className = 'validation-box invalid';
        box.textContent = `Invalid Maze: ${result.errors.join(' | ')}`;
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    root.MazeMind.app = new MazeMindApp();
  });
})(window);
