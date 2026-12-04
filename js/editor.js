(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const MazeMod = isNode ? require('./maze.js') : root.MazeMind.Maze;
  const ValidatorMod = isNode ? require('./validator.js') : root.MazeMind.Validator;

  const { CELL_TYPES, makeCell, cloneCell } = MazeMod;
  const { validateMaze } = ValidatorMod;

  const STORAGE_KEY = 'mazemind_custom_mazes_v1';

  class MazeEditor {
    constructor(initialSize = 11) {
      this.size = initialSize;
      this.undoStack = [];
      this.redoStack = [];
      this._initBlank(initialSize);
    }

    _initBlank(size) {
      this.size = size;
      this.grid = Array.from({ length: size }, (_, r) =>
        Array.from({ length: size }, (_, c) => {
          const isBorder = r === 0 || r === size - 1 || c === 0 || c === size - 1;
          return makeCell(isBorder ? CELL_TYPES.WALL : CELL_TYPES.EMPTY);
        })
      );
      this.startPos = { row: 1, col: 1 };
      this.grid[size - 2][size - 2] = makeCell(CELL_TYPES.EXIT);
    }

    _snapshot() {
      return {
        size: this.size,
        startPos: { ...this.startPos },
        grid: this.grid.map((row) => row.map((cell) => cloneCell(cell)))
      };
    }

    _restore(snap) {
      this.size = snap.size;
      this.startPos = { ...snap.startPos };
      this.grid = snap.grid.map((row) => row.map((cell) => cloneCell(cell)));
    }

    _pushUndo() {
      this.undoStack.push(this._snapshot());
      if (this.undoStack.length > 60) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }

    undo() {
      if (this.undoStack.length === 0) return false;
      this.redoStack.push(this._snapshot());
      const prev = this.undoStack.pop();
      this._restore(prev);
      return true;
    }

    redo() {
      if (this.redoStack.length === 0) return false;
      this.undoStack.push(this._snapshot());
      const next = this.redoStack.pop();
      this._restore(next);
      return true;
    }

    setSize(newSize) {
      if (newSize === this.size) return;
      this._pushUndo();
      const oldGrid = this.grid;
      const oldSize = this.size;
      const oldStart = { ...this.startPos };

      this._initBlank(newSize);
      const limit = Math.min(oldSize, newSize) - 1;
      let copiedExit = false;
      for (let r = 1; r < limit; r++) {
        for (let c = 1; c < limit; c++) {
          this.grid[r][c] = cloneCell(oldGrid[r][c]);
          if (this.grid[r][c].type === CELL_TYPES.EXIT) {
            copiedExit = true;
          }
        }
      }
      if (copiedExit && (newSize - 2 >= limit)) {
        this.grid[newSize - 2][newSize - 2] = makeCell(CELL_TYPES.EMPTY);
      }
      if (oldStart.row < newSize - 1 && oldStart.col < newSize - 1) {
        this.startPos = oldStart;
        this.grid[oldStart.row][oldStart.col] = makeCell(CELL_TYPES.EMPTY);
      }
    }

    clearMaze() {
      this._pushUndo();
      this._initBlank(this.size);
    }

    placeTile(row, col, tool, recordUndo = true) {
      if (row < 0 || row >= this.size || col < 0 || col >= this.size) return false;

      if (tool.type === 'START') {
        if (this.startPos.row === row && this.startPos.col === col) return false;
        if (recordUndo) this._pushUndo();
        this.startPos = { row, col };
        this.grid[row][col] = makeCell(CELL_TYPES.EMPTY);
        return true;
      }

      // Prevent placing non-empty object directly on Start
      if (row === this.startPos.row && col === this.startPos.col && tool.type !== CELL_TYPES.EMPTY && tool.type !== 'ERASER') {
        return false;
      }

      const nextCell = tool.type === 'ERASER'
        ? makeCell(CELL_TYPES.EMPTY)
        : makeCell(tool.type, tool.extra || {});

      const curr = this.grid[row][col];
      if (JSON.stringify(curr) === JSON.stringify(nextCell)) {
        return false;
      }

      if (recordUndo) this._pushUndo();
      this.grid[row][col] = nextCell;
      return true;
    }

    toMazeData(name = 'Custom Maze') {
      let exitPos = null;
      for (let r = 0; r < this.size; r++) {
        for (let c = 0; c < this.size; c++) {
          if (this.grid[r][c].type === CELL_TYPES.EXIT) {
            exitPos = { row: r, col: c };
          }
        }
      }

      return {
        id: `custom_${Date.now()}`,
        name,
        description: `Custom ${this.size}x${this.size} maze`,
        rows: this.size,
        cols: this.size,
        startPos: { ...this.startPos },
        exitPos,
        grid: this.grid.map((row) => row.map((cell) => cloneCell(cell)))
      };
    }

    validate() {
      return validateMaze(this.toMazeData());
    }

    toJSON(name = 'Custom Maze') {
      return JSON.stringify(this.toMazeData(name), null, 2);
    }

    fromJSON(jsonString) {
      const data = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
      if (!data || !Array.isArray(data.grid) || !data.startPos) {
        throw new Error('Invalid maze JSON: missing "grid" or "startPos".');
      }
      this._pushUndo();
      this.size = data.rows || data.grid.length;
      this.startPos = { row: data.startPos.row, col: data.startPos.col };
      this.grid = data.grid.map((row) => row.map((cell) => cloneCell(cell)));
      return true;
    }

    saveToStorage(name, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
      if (!storage) throw new Error('Storage unavailable.');
      const trimmed = (name || 'My Custom Maze').trim();
      const all = MazeEditor.listSaved(storage);
      all[trimmed] = this.toMazeData(trimmed);
      storage.setItem(STORAGE_KEY, JSON.stringify(all));
      return trimmed;
    }

    loadFromStorage(name, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
      if (!storage) throw new Error('Storage unavailable.');
      const all = MazeEditor.listSaved(storage);
      if (!all[name]) {
        throw new Error(`Saved maze "${name}" not found.`);
      }
      this.fromJSON(all[name]);
      return all[name];
    }

    static listSaved(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
      if (!storage) return {};
      try {
        const raw = storage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MazeEditor, STORAGE_KEY };
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.MazeEditor = MazeEditor;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);


