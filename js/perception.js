(function (root) {
  'use strict';

  const MazeMod = (typeof module !== 'undefined' && module.exports)
    ? require('./maze.js')
    : root.MazeMind.Maze;

  const { DIRECTIONS } = MazeMod;

  class Perception {
    /**
     * Observes only the current cell, its 4 cardinal neighbors, and local clues.
     * No distant cells are ever accessed.
     */
    observe(environment) {
      const pos = environment.getAgentPosition();
      const currentCell = environment.getLocalCell(pos.row, pos.col);
      const clues = environment.getLocalClues();

      const neighbors = {};
      for (const dir of DIRECTIONS) {
        const nr = pos.row + dir.dr;
        const nc = pos.col + dir.dc;
        const cell = environment.getLocalCell(nr, nc);
        neighbors[dir.name] = {
          direction: dir,
          row: nr,
          col: nc,
          type: cell.type,
          cell
        };
      }

      return {
        position: { row: pos.row, col: pos.col },
        current: { row: pos.row, col: pos.col, type: currentCell.type, cell: currentCell },
        neighbors,
        clues
      };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Perception };
  } else {
    root.MazeMind = root.MazeMind || {};
    root.MazeMind.Perception = Perception;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
