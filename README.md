# MAZE MIND — Knowledge-Based Intelligent Maze Solver

**MAZE MIND** is an interactive, browser-based AI simulation where an autonomous agent navigates partially observable grid mazes **without any prior knowledge of the layout**. Built with vanilla HTML5, CSS3, and modular JavaScript (zero external dependencies), it demonstrates how a model- and knowledge-based agent combines **local perception**, a **dynamic Knowledge Base (KB)**, a **forward-chaining IF–THEN Inference Engine**, and a **Breadth-First Search (BFS) Path Planner** to explore unknown territory, deduce hidden hazards, solve multi-step puzzles, and reach the exit.

---

## Core Concept & AI Architecture

Unlike standard pathfinding visualizers that compute a shortest path over a fully known grid, **MAZE MIND** enforces strict **perception isolation**:

- The agent starts with an **empty internal map** (every unvisited cell is `UNKNOWN`, and the exit coordinates are unknown).
- On each tick, the agent perceives only its **current cell**, **4-connected adjacent neighbors** (North, South, East, West), and **local hazard clues** (warnings when a hazard is adjacent).
- The **Inference Engine** evaluates 12 deterministic **IF–THEN rules** against new observations and movement outcomes to update facts, mark prohibitions, deduce safe or confirmed-hazard cells, track inventory, and map puzzle links.
- The **BFS Planner** computes optimal routes strictly over the agent's internal `KnowledgeBase`, prioritizing known goals and unexplored frontiers while avoiding confirmed and suspected hazards.

```mermaid
flowchart LR
    ENV["Environment<br/>(Ground Truth)"] -->|Local 4-Neighbor Observation| PERC["Perception<br/>(Sensor Model)"]
    PERC -->|Current Cell, Neighbors & Clues| KB["Knowledge Base<br/>(Internal World Model)"]
    KB <-->|Facts, Prohibitions & Entity States| INF["Inference Engine<br/>(12 IF–THEN Rules)"]
    KB -->|Explored Map & Frontiers| PLAN["BFS Path Planner<br/>(Safe + Cautious Fallback)"]
    PLAN -->|Next Step| ACT["Agent Action"]
    ACT -->|Move / Interact| ENV
```

---

## Key Features

### 1. Three Playable Modes
- **Existing Scenarios:** Four curated presets designed to showcase progressive reasoning challenges:
  1. *Classic Labyrinth (11×11)* — Standard maze navigation and frontier exploration.
  2. *Key & Locked Door (9×9)* — Goal-directed key retrieval to unlock gated paths.
  3. *Dead End & Alternate Route (9×9)* — Backtracking and dynamic replanning when corridors terminate.
  4. *Multi-Lock Vault (15×15)* — Complex puzzle combining multiple keys (`A`, `B`), switches/barriers, teleporters, and hazards.
- **Random Maze Generator:** Procedural, reproducible maze generation with:
  - Configurable grid sizes: `11×11`, `15×15`, `19×19`, and `21×21`.
  - Difficulty presets: *Easy*, *Medium*, and *Hard*.
  - Custom or auto-generated **seeds** for deterministic replayability.
- **Custom Maze Editor:** A full interactive level designer featuring:
  - Click-and-drag tile painter with a complete tile palette.
  - **Undo / Redo** edit history and dynamic grid resizing.
  - Live structural and solvability validation (`js/validator.js`).
  - Local browser save/load (`localStorage`), **JSON export/import**, and one-click **Test with AI** execution.

### 2. Rich Interactive Environment & Mechanics
- **Fog of War & Map Views:** Switch seamlessly between three visualization modes:
  - **Split View:** Side-by-side comparison of the *Agent Knowledge Map* vs. the *Actual Environment*.
  - **Agent Knowledge Map Only:** Experience the maze strictly from the AI's perspective.
  - **Actual Environment Only:** Inspect the ground-truth layout and puzzle mechanics.
- **Dynamic Puzzle & Hazard Elements:**
  - **Keys & Locked Doors:** Specific key IDs unlock matching locked doors upon contact.
  - **Switches & Linked Barriers:** Activating a switch remotely opens its linked barrier and updates the agent's Knowledge Base.
  - **Paired Teleporters:** Stepping onto a teleporter reveals its destination link and enables cross-map BFS routing.
  - **Suspected vs. Confirmed Hazards:** Adjacent hazard warnings mark neighboring unknown cells as *potential hazards*; through multi-angle deduction, the inference engine narrows down and confirms exact hazard coordinates.

### 3. Real-Time AI Introspection & Controls
- **Execution Controls:** **Start**, **Pause**, single-**Step** execution, **Reset**, and a continuous speed slider (`30 ms` to `800 ms` per tick).
- **Live Telemetry:** Real-time counters for **Total Moves**, **Cells Explored**, **Rules Triggered**, **Revisited Cells**, **Current Coordinates**, and **Hazard Hits**.
- **Knowledge Base & Reasoning Inspector:**
  - Live inventory (acquired keys), discovered exit coordinates, door/switch/teleporter state tracking, and discovered walls.
  - Active **IF–THEN Inference Rules** panel with live firing counts.
  - Step-by-step **Inference & Reasoning Log** explaining every fact, rule activation, and BFS planning decision.

---

## How the Inference & Planning Cycle Works

### Forward-Chaining IF–THEN Rules (`js/inferenceEngine.js`)
Every step triggers the rule engine to assert new facts into the `KnowledgeBase`:

| Rule ID | Name | Summary |
| :--- | :--- | :--- |
| `RULE_1` | **Wall Prohibition** | Marks observed adjacent `WALL` cells and prohibits movement into them. |
| `RULE_2` | **Key Acquisition** | Adds a collected key ID to the agent's inventory and clears the cell. |
| `RULE_3` | **Door Unlock Inference** | Deduces a locked door is passable when the matching key is held. |
| `RULE_4` | **Door State Update** | Updates a door's KB state to unlocked upon traversing/unlocking it. |
| `RULE_5` | **Exit Goal Identification** | Registers the `EXIT` coordinates in the KB as soon as it is observed. |
| `RULE_6` | **Visited Memory** | Tracks visited coordinates to avoid redundant loops and count revisits. |
| `RULE_7` | **Locked Door Barrier** | Prohibits movement through a locked door until the required key is acquired. |
| `RULE_8` | **Switch Activation & Barrier Inference** | Records switch activation and marks linked barriers as open in the KB. |
| `RULE_9` | **Remote Barrier Blockade** | Treats unactivated barriers as impassable obstacles until their switch is triggered. |
| `RULE_10` | **Teleporter Connection Discovery** | Maps source-to-destination teleporter pairs upon traversal. |
| `RULE_11` | **Hazard Clue & Safe Cell Inference** | Marks unvisited neighbors as safe when no hazard clue is present, or flags potential hazards when a clue is detected. |
| `RULE_12` | **Confirmed Hazard Deduction** | Eliminates safe candidates to pinpoint and prohibit confirmed hazard cells. |

### Two-Pass BFS Path Planner (`js/planner.js`)
The planner runs Breadth-First Search strictly on the agent's known map in two passes:
1. **Pass 1 (Strictly Safe):** Avoids both confirmed and suspected hazards.
2. **Pass 2 (Cautious Fallback):** If no strictly safe route exists, permits paths through suspected hazards (while still avoiding confirmed hazards).

Within each pass, targets are prioritized in order:
1. **Known `EXIT`** (shortest known path to victory)
2. **Discovered uncollected `KEY`**
3. **Discovered unactivated `SWITCH`**
4. **Nearest unexplored `FRONTIER`** (known passable cell adjacent to at least one `UNKNOWN` cell)
5. **Unexplored `TELEPORTER`** (known teleporter whose destination link is not yet mapped)

---

## Modular Codebase Structure

All JavaScript modules use a dual-compatible IIFE/CommonJS pattern, allowing them to run directly in the browser via `<script defer>` tags as well as in Node.js for automated testing.

```text
MAZE-MIND/
├── index.html              # Main UI shell, mode bars, editor layout, grids, and inspector panels
├── styles.css              # Dashboard layout, responsive grid styling, and tile/agent visual states
├── js/
│   ├── maze.js             # Grid data structures, tile/cell definitions, directions, and preset scenarios
│   ├── validator.js        # Custom maze structural & solvability validation logic
│   ├── generator.js        # Seeded procedural maze generator (size & difficulty configurable)
│   ├── environment.js      # Ground-truth world state, perception guard, and puzzle/hazard physics
│   ├── perception.js       # Agent sensor model for local 4-neighbor observation and hazard clues
│   ├── knowledgeBase.js    # Internal world model, visited tracking, frontiers, and entity state memory
│   ├── inferenceEngine.js  # Forward-chaining IF–THEN rule engine (RULE_1 – RULE_12)
│   ├── planner.js          # Two-pass BFS path planner over the Knowledge Base
│   ├── agent.js            # Autonomous agent loop (perceive → infer → plan → act) and telemetry
│   ├── editor.js           # Custom maze editor state, Undo/Redo history, validation, and JSON I/O
│   ├── renderer.js         # DOM rendering for Split/Knowledge/Actual grids, rules, KB, and logs
│   └── main.js             # Application controller, event bindings, simulation timer, and mode switching
└── tests/
    └── testSuite.js        # Automated Node.js test suite (perception isolation, scenarios, generator, editor)
```

---

## Getting Started

### Run in the Browser
No build step, bundler, or package installation is required.

1. Clone or download this repository.
2. Open [index.html](index.html) directly in any modern web browser (Chrome, Edge, Firefox, Safari) — or serve the folder with any static file server:
   ```bash
   # Example using Python's built-in HTTP server
   python -m http.server 8080
   ```
   Then visit `http://localhost:8080`.

### Run the Automated Test Suite
The test suite in [tests/testSuite.js](tests/testSuite.js) verifies perception isolation, incomplete initial knowledge, all 4 preset scenarios, seeded maze generation, and editor validation using Node.js:

```bash
node tests/testSuite.js
```

---

## Tech Stack
- **Frontend:** Vanilla HTML5, CSS3 (CSS Grid & Flexbox), Modular ES5/ES6 JavaScript
- **AI Techniques:** Knowledge Representation, Forward-Chaining Rule-Based Inference, Frontier-Based Exploration, Breadth-First Search (BFS)
- **Testing:** Node.js `assert`
