'use strict';

const assert = require('assert');
const { getScenario, parseLayout, CELL_TYPES } = require('../js/maze.js');
const { validateMaze } = require('../js/validator.js');
const { generateMaze } = require('../js/generator.js');
const { Environment } = require('../js/environment.js');
const { MazeAgent } = require('../js/agent.js');
const { MazeEditor } = require('../js/editor.js');

function runAgentToCompletion(mazeData, maxSteps = 2000) {
  const env = new Environment(mazeData);
  const agent = new MazeAgent(env);
  let steps = 0;
  while (agent.status !== 'SOLVED' && agent.status !== 'STUCK' && steps < maxSteps) {
    agent.step();
    steps++;
  }
  return { env, agent, steps };
}

function testPerceptionIsolation() {
  const mazeData = getScenario('classic');
  const env = new Environment(mazeData);
  assert.throws(
    () => env.getLocalCell(mazeData.startPos.row + 2, mazeData.startPos.col),
    /Perception violation/
  );
  console.log('[PASS] Perception isolation: distant cells cannot be observed.');
}

function testInitialKnowledgeIsIncomplete() {
  const mazeData = getScenario('classic');
  const env = new Environment(mazeData);
  const agent = new MazeAgent(env);
  const kb = agent.kb.getSnapshot();

  let unknownCount = 0;
  for (let r = 0; r < kb.rows; r++) {
    for (let c = 0; c < kb.cols; c++) {
      if (kb.map[r][c].type === CELL_TYPES.UNKNOWN) unknownCount++;
    }
  }
  assert.ok(unknownCount >= 110, `Expected >= 110 unknown cells initially, got ${unknownCount}`);
  assert.strictEqual(kb.knownExitPos, null);
  console.log(`[PASS] Initial Knowledge Base is incomplete (${unknownCount}/121 cells UNKNOWN).`);
}

function testPresetScenarios() {
  for (const id of ['classic', 'key_door', 'dead_end', 'complex_15']) {
    const { agent, env } = runAgentToCompletion(getScenario(id));
    assert.strictEqual(agent.status, 'SOLVED', `Scenario ${id} must be solved`);
    assert.strictEqual(env.completed, true);
  }

  // Verify Multi-Lock Vault (complex_15) exercised keys, switches, teleporters
  const { agent: cAgent } = runAgentToCompletion(getScenario('complex_15'));
  const kb = cAgent.kb.getSnapshot();
  assert.ok(kb.acquiredKeys.includes('A') && kb.acquiredKeys.includes('B'), 'Both keys A and B must be acquired');
  assert.ok(kb.switchBarrierLinks.length >= 1, 'Switch-barrier link must be discovered');
  assert.ok(kb.teleporterLinks.length >= 1, 'Teleporter link must be discovered');
  console.log(`[PASS] Preset scenarios (classic, key_door, dead_end, complex_15) all solved.`);
}

function testProceduralGeneration() {
  // Reproducibility
  const m1 = generateMaze({ size: 15, difficulty: 'medium', seed: 'alpha-99' });
  const m2 = generateMaze({ size: 15, difficulty: 'medium', seed: 'alpha-99' });
  const m3 = generateMaze({ size: 15, difficulty: 'medium', seed: 'beta-100' });
  assert.strictEqual(JSON.stringify(m1.grid), JSON.stringify(m2.grid), 'Same seed must reproduce exact maze');
  assert.notStrictEqual(JSON.stringify(m1.grid), JSON.stringify(m3.grid), 'Different seeds must produce different mazes');

  // Dimensions & difficulties
  for (const size of [11, 15, 19, 21]) {
    for (const difficulty of ['easy', 'medium', 'hard']) {
      const maze = generateMaze({ size, difficulty, seed: `dim-${size}-${difficulty}` });
      const check = validateMaze(maze);
      assert.strictEqual(check.valid, true, `Generated ${size}x${size} ${difficulty} must be valid`);

      const { agent } = runAgentToCompletion(maze);
      assert.strictEqual(agent.status, 'SOLVED', `Agent must solve generated ${size}x${size} ${difficulty}`);
    }
  }
  console.log('[PASS] Procedural generation: seed reproducibility, 11/15/19/21 dimensions, Easy/Medium/Hard all valid and solved.');
}

function testHazardDeductionAndAvoidance() {
  // Craft a maze where a hazard is on a dead-end branch and deducible from clues,
  // while a safe alternate corridor leads to the exit.
  const layout = [
    '#######',
    '#S..H.#',
    '#.#.###',
    '#....E#',
    '#######'
  ];
  const mazeData = parseLayout(layout, {
    'H': { type: CELL_TYPES.HAZARD }
  });

  const { agent } = runAgentToCompletion(mazeData);
  assert.strictEqual(agent.status, 'SOLVED', 'Agent must solve maze with hazard');
  assert.strictEqual(agent.hazardHits, 0, 'Agent must avoid hazard using clues');
  console.log(`[PASS] Hazard perception & avoidance: solved with ${agent.hazardHits} hazard hits.`);
}

function testMazeEditorAndValidation() {
  const editor = new MazeEditor(11);

  // Tile placement & erasing
  assert.strictEqual(editor.placeTile(2, 2, { type: CELL_TYPES.WALL }), true);
  assert.strictEqual(editor.grid[2][2].type, CELL_TYPES.WALL);
  assert.strictEqual(editor.placeTile(2, 2, { type: 'ERASER' }), true);
  assert.strictEqual(editor.grid[2][2].type, CELL_TYPES.EMPTY);

  // Undo & Redo
  assert.strictEqual(editor.undo(), true);
  assert.strictEqual(editor.grid[2][2].type, CELL_TYPES.WALL);
  assert.strictEqual(editor.redo(), true);
  assert.strictEqual(editor.grid[2][2].type, CELL_TYPES.EMPTY);

  // Resizing
  editor.setSize(15);
  assert.strictEqual(editor.size, 15);
  assert.strictEqual(editor.grid.length, 15);

  // Invalid maze detection (missing matching key for door)
  editor.placeTile(3, 3, { type: CELL_TYPES.LOCKED_DOOR, extra: { id: 'A' } });
  const invalidRes = editor.validate();
  assert.strictEqual(invalidRes.valid, false, 'Door without key must fail validation');

  // Fix by placing matching Key A
  editor.placeTile(1, 3, { type: CELL_TYPES.KEY, extra: { id: 'A' } });
  const validRes = editor.validate();
  assert.strictEqual(validRes.valid, true, 'Maze with matching key and reachable exit must pass validation');

  // Save/Load & JSON Export/Import
  const mockStorage = {
    _data: {},
    getItem(k) { return this._data[k] || null; },
    setItem(k, v) { this._data[k] = v; }
  };
  editor.saveToStorage('TestMaze', mockStorage);
  const json = editor.toJSON('TestMaze');

  const editor2 = new MazeEditor(11);
  editor2.fromJSON(json);
  assert.strictEqual(editor2.size, 15);
  assert.strictEqual(editor2.grid[1][3].type, CELL_TYPES.KEY);

  // Test with AI
  const { agent } = runAgentToCompletion(editor2.toMazeData('TestMaze'));
  assert.strictEqual(agent.status, 'SOLVED', 'AI must solve custom editor maze');
  console.log('[PASS] Maze Editor: placement, erasing, undo/redo, resize, validation, save/load, JSON import/export, and AI solve.');
}

function main() {
  testPerceptionIsolation();
  testInitialKnowledgeIsIncomplete();
  testPresetScenarios();
  testProceduralGeneration();
  testHazardDeductionAndAvoidance();
  testMazeEditorAndValidation();
  console.log('\nAll expanded MAZE MIND tests passed!');
}

main();
