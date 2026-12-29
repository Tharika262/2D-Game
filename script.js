const canvas = document.querySelector("#game-canvas");
const context = canvas.getContext("2d");
let selectedTool = "inspect";
let mapDisplayMode = "tactical";
let mapZoomPercent = 100;
let selectedCell = null;
let hoveredCell = null;
let pendingEvacuationStart = null;
const evacuationRoutes = new Map();
const INITIAL_FIREBREAK_RESOURCES = 12;
let availableFirebreakResources = INITIAL_FIREBREAK_RESOURCES;
let missionDurationSeconds = 180;
const SCORE_REWARDS = Object.freeze({
  FIREBREAK: 10,
  WATER_DROP: 25,
  EVACUATION_ROUTE: 50,
});
let currentLevel = 1;
let missionScore = 0;
let remainingMissionTime = missionDurationSeconds;
let lastRenderedRemainingSeconds = missionDurationSeconds;
let tutorialStep = "firebreak";
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const GAME_STATES = Object.freeze({
  START: "START",
  PLAYING: "PLAYING",
  PAUSED: "PAUSED",
  LEVEL_COMPLETE: "LEVEL-COMPLETE",
  GAME_OVER: "GAME-OVER",
});

const ALLOWED_TRANSITIONS = Object.freeze({
  [GAME_STATES.START]: [GAME_STATES.PLAYING],
  [GAME_STATES.PLAYING]: [GAME_STATES.PAUSED, GAME_STATES.LEVEL_COMPLETE, GAME_STATES.GAME_OVER],
  [GAME_STATES.PAUSED]: [GAME_STATES.PLAYING],
  [GAME_STATES.LEVEL_COMPLETE]: [GAME_STATES.START, GAME_STATES.PLAYING],
  [GAME_STATES.GAME_OVER]: [GAME_STATES.START, GAME_STATES.PLAYING],
});

const STATE_PRESENTATION = Object.freeze({
  [GAME_STATES.START]: {
    status: "MISSION STAGED",
    eyebrow: "LEVEL 1 · FIELD BASICS",
    title: "Ready for your first deployment?",
    description: "Place a firebreak, establish an evacuation route, then contain the wildfire.",
    action: "Start tutorial",
    hint: "Complete three field objectives to secure Pinewatch.",
  },
  [GAME_STATES.PLAYING]: {
    status: "LIVE MAP",
  },
  [GAME_STATES.PAUSED]: {
    status: "MISSION PAUSED",
    eyebrow: "COMMAND PAUSED",
    title: "Mission paused",
    description: "The fire and mission clock are standing by. Resume when you are ready.",
    action: "Resume mission",
    hint: "Press Space or select Resume mission to continue.",
  },
  [GAME_STATES.LEVEL_COMPLETE]: {
    status: "OBJECTIVES SECURED",
    eyebrow: "OPERATION COMPLETE",
    title: "Sector secured",
    description: "The operation is complete. Return to the briefing to prepare for another deployment.",
    action: "Return to briefing",
    hint: "Your progress has been secured.",
  },
  [GAME_STATES.GAME_OVER]: {
    status: "MISSION FAILED",
    eyebrow: "OPERATION ENDED",
    title: "The fire has spread",
    description: "The response could not contain the fire. Review the field briefing and try again.",
    action: "Restart Level",
    hint: "Your final score is recorded.",
  },
});

class GameStateManager {
  constructor() {
    this.state = GAME_STATES.START;
    this.stateScreen = document.querySelector("#game-state-screen");
    this.stateLabel = document.querySelector("#mission-state-label");
    this.eyebrow = document.querySelector("#game-state-eyebrow");
    this.title = document.querySelector("#game-state-title");
    this.description = document.querySelector("#game-state-description");
    this.action = document.querySelector("#game-state-action");
    this.hint = this.stateScreen.querySelector(".game-state-screen__hint");

    this.action.addEventListener("click", () => {
      if (this.state === GAME_STATES.START) {
        this.start();
      } else if (this.state === GAME_STATES.PAUSED) {
        this.togglePause();
      } else if (this.state === GAME_STATES.LEVEL_COMPLETE && currentLevel === 1) {
        this.startNextLevel();
      } else if (this.state === GAME_STATES.GAME_OVER) {
        this.restartLevel();
      } else if (this.state === GAME_STATES.LEVEL_COMPLETE) {
        this.reset();
      }
    });

    this.renderState();
  }

  start() {
    this.transitionTo(GAME_STATES.PLAYING);
  }

  togglePause() {
    if (this.state === GAME_STATES.PLAYING) {
      this.transitionTo(GAME_STATES.PAUSED);
    } else if (this.state === GAME_STATES.PAUSED) {
      this.transitionTo(GAME_STATES.PLAYING);
    }
  }

  completeLevel() {
    this.transitionTo(GAME_STATES.LEVEL_COMPLETE);
  }

  startNextLevel() {
    if (this.state !== GAME_STATES.LEVEL_COMPLETE || currentLevel !== 1) {
      throw new Error("The next level is only available after completing Level 1.");
    }

    tutorialStep = "level2Firebreak";
    currentLevel = 2;
    this.transitionTo(GAME_STATES.PLAYING);
    loadLevel(currentLevel);
  }

  gameOver(reason = "fire") {
    this.gameOverReason = reason;
    this.transitionTo(GAME_STATES.GAME_OVER);
  }

  restartLevel() {
    if (this.state !== GAME_STATES.GAME_OVER) {
      throw new Error("A level can only be restarted after game over.");
    }

    missionScore = 0;
    tutorialStep = currentLevel === 1 ? "firebreak" : "level2Firebreak";
    this.transitionTo(GAME_STATES.PLAYING);
    loadLevel(currentLevel);
  }

  reset() {
    this.transitionTo(GAME_STATES.START);
  }

  transitionTo(nextState) {
    if (!Object.values(GAME_STATES).includes(nextState)) {
      throw new Error(`Unknown game state: ${nextState}`);
    }
    if (!ALLOWED_TRANSITIONS[this.state].includes(nextState)) {
      throw new Error(`Cannot transition from ${this.state} to ${nextState}`);
    }

    const previousState = this.state;
    this.state = nextState;
    this.renderState();
    window.dispatchEvent(new CustomEvent("firebreak:statechange", {
      detail: { previousState, currentState: nextState },
    }));
  }

  renderState() {
    let presentation = STATE_PRESENTATION[this.state];
    if (this.state === GAME_STATES.START && currentLevel === 2) {
      presentation = {
        ...presentation,
        eyebrow: "LEVEL 2 · SPLIT FRONT",
        title: "Ready to face both fire fronts?",
        description: "Place a firebreak, secure both evacuation routes, and contain both fire fronts.",
        action: "Deploy to Level 2",
        hint: "Twin Ridge has two active fire lines and a smaller barrier supply.",
      };
    }
    if (this.state === GAME_STATES.LEVEL_COMPLETE && currentLevel === 1) {
      presentation = {
        ...presentation,
        eyebrow: "LEVEL 1 SECURED",
        title: "Wildfire contained",
        description: "The fire is out, your evacuation route is safe, and all Level 1 objectives are complete.",
        action: "Next Level",
        hint: "Your score carries forward into Level 2.",
      };
    }
    if (this.state === GAME_STATES.LEVEL_COMPLETE && currentLevel === 2) {
      presentation = {
        ...presentation,
        status: "VICTORY",
        eyebrow: "MISSION COMPLETE",
        title: "Wildfire contained",
        description: "Both evacuation routes are safe and no active fire remains.",
        action: "Return to briefing",
        hint: `Final score: ${missionScore} points.`,
      };
    }
    if (this.state === GAME_STATES.GAME_OVER) {
      presentation = {
        ...presentation,
        action: "Restart Level",
        hint: `Final score: ${missionScore} points.`,
      };
      if (this.gameOverReason === "time") {
        presentation = {
          ...presentation,
          eyebrow: "TIME EXPIRED",
          title: "The response window closed",
          description: "The mission timer reached zero before the level objectives were secured.",
        };
      } else if (this.gameOverReason === "evacuation") {
        presentation = {
          ...presentation,
          eyebrow: "EVACUATION OBJECTIVE LOST",
          title: "Evacuation point overrun",
          description: "Fire destroyed a required evacuation start. Restart the level to try again.",
        };
      } else if (this.gameOverReason === "firebreak") {
        presentation = {
          ...presentation,
          eyebrow: "FIREBREAK OBJECTIVE LOST",
          title: "No firebreaks remain",
          description: "The required firebreak was not placed before the supply ran out.",
        };
      }
    }
    this.stateLabel.textContent = presentation.status;
    this.stateScreen.hidden = this.state === GAME_STATES.PLAYING;

    if (this.stateScreen.hidden) {
      return;
    }

    this.eyebrow.textContent = presentation.eyebrow;
    this.title.textContent = presentation.title;
    this.description.textContent = presentation.description;
    this.action.textContent = presentation.action;
    this.hint.textContent = presentation.hint;
  }
}

const MAP_COLUMNS = 24;
const MAP_ROWS = 18;
const CELL_TYPES = Object.freeze({
  GRASS: "grass",
  FOREST: "forest",
  TRAIL: "trail",
  FIREBREAK: "firebreak",
  SAFE_ZONE: "safe-zone",
});
const SAFE_ZONES = [
  { column: 2, row: 2, columns: 3, rows: 3, label: "SAFE ZONE 01" },
  { column: 19, row: 14, columns: 3, rows: 3, label: "SAFE ZONE 02" },
];
const FIRE_LOCATIONS = [
  { column: 22, row: 3, intensity: "high" },
  { column: 22, row: 7, intensity: "medium" },
];
const EVACUATION_POINTS = [
  { column: 3, row: 3, label: "EVAC 01" },
  { column: 20, row: 15, label: "EVAC 02" },
];
const EVACUATION_STARTS = [
  { id: "start-01", column: 8, row: 12, label: "START 01" },
  { id: "start-02", column: 16, row: 5, label: "START 02" },
];
const COMMANDER_POSITION = { column: 12, row: 12 };
const LEVEL_CONFIGS = Object.freeze({
  1: {
    operationName: "Operation Pinewatch",
    mapName: "Pinewatch region",
    mapSeed: 1847,
    forestThreshold: 0.52,
    firebreakResources: 12,
    missionDurationSeconds: 180,
    spreadInterval: 3.5,
    maxFireCells: 48,
    fireLocations: FIRE_LOCATIONS,
    trailRoutes: [
      [[-1, 15], [3, 14], [6, 16], [9, 13], [12, 11], [15, 8], [14, 6], [18, 5], [21, 2], [24, 0]],
      [[9, 13], [7, 10], [8, 7], [11, 5]],
      [[15, 8], [18, 9], [21, 9], [24, 11]],
    ],
    firebreakRoutes: [
      [[18, 1], [17, 5], [18, 8], [20, 10], [22, 12]],
      [[18, 8], [20, 6], [23, 5]],
    ],
    alertTitle: "Fire front advancing",
    alertDetail: "Sector 4 · 1.8 km from power station",
  },
  2: {
    operationName: "Operation Twin Ridge",
    mapName: "Twin Ridge forest",
    mapSeed: 9473,
    forestThreshold: 0.48,
    firebreakResources: 10,
    missionDurationSeconds: 210,
    spreadInterval: 3.2,
    maxFireCells: 54,
    fireLocations: [
      { column: 1, row: 8, intensity: "medium" },
      { column: 22, row: 9, intensity: "high" },
    ],
    trailRoutes: [
      [[-1, 8], [4, 8], [8, 10], [12, 8], [16, 10], [20, 8], [24, 10]],
      [[4, 8], [5, 12], [9, 14], [13, 13], [17, 15], [22, 17]],
      [[12, 8], [13, 4], [17, 3], [21, 5]],
    ],
    firebreakRoutes: [
      [[12, 0], [12, 4], [11, 8], [12, 12]],
    ],
    alertTitle: "Two fronts closing in",
    alertDetail: "West + east fire lines · Protect both evacuation corridors",
  },
});

function createRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function createForestMap(level = currentLevel) {
  const settings = LEVEL_CONFIGS[level];
  if (!settings) {
    throw new RangeError(`Unknown forest map level: ${level}`);
  }

  const random = createRandom(settings.mapSeed);
  const terrainNoise = Array.from({ length: MAP_ROWS }, () =>
    Array.from({ length: MAP_COLUMNS }, random),
  );
  const cells = terrainNoise.map((rowNoise, row) =>
    rowNoise.map((noise, column) => {
      let nearbyTotal = 0;
      let nearbyCount = 0;

      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          const nearbyRow = row + offsetY;
          const nearbyColumn = column + offsetX;
          if (nearbyRow >= 0 && nearbyRow < MAP_ROWS && nearbyColumn >= 0 && nearbyColumn < MAP_COLUMNS) {
            nearbyTotal += terrainNoise[nearbyRow][nearbyColumn];
            nearbyCount += 1;
          }
        }
      }

      const type = nearbyTotal / nearbyCount > settings.forestThreshold ? CELL_TYPES.FOREST : CELL_TYPES.GRASS;
      return {
        type,
        variation: noise,
        seed: Math.floor(random() * 2147483646) + 1,
        treeCount: type === CELL_TYPES.FOREST ? (random() > 0.76 ? 2 : 1) : 0,
        hasBush: type === CELL_TYPES.FOREST && random() > 0.62,
        hasRock: random() > (type === CELL_TYPES.FOREST ? 0.91 : 0.84),
      };
    }),
  );

  settings.trailRoutes.forEach((route) => paintRoute(cells, route, CELL_TYPES.TRAIL));
  settings.firebreakRoutes.forEach((route) => paintRoute(cells, route, CELL_TYPES.FIREBREAK));

  SAFE_ZONES.forEach((zone) => {
    for (let row = zone.row; row < zone.row + zone.rows; row += 1) {
      for (let column = zone.column; column < zone.column + zone.columns; column += 1) {
        cells[row][column].type = CELL_TYPES.SAFE_ZONE;
      }
    }
  });
  cells.forEach((row) => row.forEach((cell) => {
    cell.baseType = cell.type;
  }));

  const reservedFireCells = new Set();
  const fireLocations = settings.fireLocations.map((fire) => {
    const location = findNearestForestCell(cells, fire.column, fire.row, reservedFireCells);
    reservedFireCells.add(`${location.column},${location.row}`);
    return { ...fire, ...location };
  });

  return {
    level,
    columns: MAP_COLUMNS,
    rows: MAP_ROWS,
    cells,
    safeZones: SAFE_ZONES,
    fireLocations,
    evacuationPoints: EVACUATION_POINTS,
    commander: COMMANDER_POSITION,
    operationName: settings.operationName,
    mapName: settings.mapName,
    alertTitle: settings.alertTitle,
    alertDetail: settings.alertDetail,
  };
}

function findNearestForestCell(cells, targetColumn, targetRow, reservedCells) {
  const candidates = [];

  cells.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      if (cell.type !== CELL_TYPES.FOREST || reservedCells.has(`${columnIndex},${rowIndex}`)) {
        return;
      }

      let forestNeighbors = 0;
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          if (!offsetX && !offsetY) {
            continue;
          }
          const neighbor = cells[rowIndex + offsetY] && cells[rowIndex + offsetY][columnIndex + offsetX];
          if (neighbor && neighbor.type === CELL_TYPES.FOREST) {
            forestNeighbors += 1;
          }
        }
      }

      candidates.push({
        column: columnIndex,
        row: rowIndex,
        forestNeighbors,
        distance: Math.abs(columnIndex - targetColumn) + Math.abs(rowIndex - targetRow),
      });
    });
  });

  if (!candidates.length) {
    throw new Error("The forest map has no cells that can catch fire.");
  }
  candidates.sort((first, second) =>
    Number(second.forestNeighbors > 0) - Number(first.forestNeighbors > 0) ||
    first.distance - second.distance ||
    second.forestNeighbors - first.forestNeighbors,
  );
  return { column: candidates[0].column, row: candidates[0].row };
}

function paintRoute(cells, waypoints, type) {
  for (let index = 0; index < waypoints.length - 1; index += 1) {
    const [startColumn, startRow] = waypoints[index];
    const [endColumn, endRow] = waypoints[index + 1];
    const steps = Math.max(Math.abs(endColumn - startColumn), Math.abs(endRow - startRow)) * 4;

    for (let step = 0; step <= steps; step += 1) {
      const progress = steps === 0 ? 0 : step / steps;
      const column = Math.round(startColumn + (endColumn - startColumn) * progress);
      const row = Math.round(startRow + (endRow - startRow) * progress);

      if (row >= 0 && row < MAP_ROWS && column >= 0 && column < MAP_COLUMNS) {
        cells[row][column].type = type;
      }
    }
  }
}

const forestMap = createForestMap(currentLevel);

class WildfireSimulation {
  constructor(map) {
    this.map = map;
    this.burnDuration = 18;
    this.random = createRandom(7391 + map.level * 113);
    this.elapsed = 0;
    this.spreadElapsed = 0;
    this.totalIgnited = 0;
    this.configureForLevel();
  }

  configureForLevel() {
    const settings = LEVEL_CONFIGS[this.map.level];
    if (!settings) {
      throw new RangeError(`Unknown wildfire level: ${this.map.level}`);
    }

    this.spreadInterval = settings.spreadInterval;
    this.maxFireCells = settings.maxFireCells;
    this.reset();
  }

  reset() {
    this.map.cells.forEach((row) => {
      row.forEach((cell) => {
        delete cell.fire;
      });
    });
    this.random = createRandom(7391 + this.map.level * 113);
    this.elapsed = 0;
    this.spreadElapsed = 0;
    this.totalIgnited = 0;

    this.map.fireLocations.forEach((fire) => this.ignite(fire.column, fire.row, true, fire.intensity));
  }

  update(deltaTime) {
    this.elapsed += deltaTime;
    this.map.cells.forEach((row) => {
      row.forEach((cell) => {
        if (cell.fire && cell.fire.status === "burning") {
          cell.fire.age += deltaTime;
          if (cell.fire.age >= this.burnDuration) {
            cell.fire.status = "burned";
          }
        }
      });
    });

    this.spreadElapsed += deltaTime;
    while (this.spreadElapsed >= this.spreadInterval) {
      this.spreadElapsed -= this.spreadInterval;
      this.spreadToNearbyCells();
    }
  }

  ignite(column, row, isOrigin = false, intensity = "medium") {
    const cell = this.map.cells[row] && this.map.cells[row][column];
    if (!cell) {
      throw new RangeError(`Fire cell is outside the map: ${column}, ${row}`);
    }
    if (cell.type !== CELL_TYPES.FOREST) {
      throw new Error(`Fire can only spread to forest cells: ${column}, ${row}`);
    }
    if (cell.fire || this.totalIgnited >= this.maxFireCells) {
      return false;
    }

    cell.fire = {
      status: "burning",
      age: 0,
      flicker: this.random() * Math.PI * 2,
      isOrigin,
      intensity,
    };
    this.totalIgnited += 1;
    return true;
  }

  spreadToNearbyCells() {
    if (this.totalIgnited >= this.maxFireCells) {
      return;
    }

    const sources = [];
    this.map.cells.forEach((row, rowIndex) => {
      row.forEach((cell, columnIndex) => {
        if (cell.fire && cell.fire.status === "burning") {
          sources.push({ column: columnIndex, row: rowIndex });
        }
      });
    });

    const neighbors = [
      [-1, -1], [0, -1], [1, -1],
      [-1, 0], [1, 0],
      [-1, 1], [0, 1], [1, 1],
    ];
    const targets = [];
    const scheduled = new Set();

    for (const source of sources) {
      if (targets.length >= 2 || this.totalIgnited + targets.length >= this.maxFireCells) {
        break;
      }

      const candidates = neighbors
        .map(([offsetX, offsetY]) => ({
          column: source.column + offsetX,
          row: source.row + offsetY,
        }))
        .filter(({ column, row }) => {
          const cell = this.map.cells[row] && this.map.cells[row][column];
          if (
            !cell ||
            cell.type !== CELL_TYPES.FOREST ||
            cell.fire ||
            scheduled.has(`${column},${row}`)
          ) {
            return false;
          }

          const diagonal = column !== source.column && row !== source.row;
          if (diagonal) {
            const horizontalStep = this.map.cells[source.row][column];
            const verticalStep = this.map.cells[row][source.column];
            return horizontalStep.type === CELL_TYPES.FOREST && verticalStep.type === CELL_TYPES.FOREST;
          }
          return true;
        });

      if (candidates.length && this.random() < 0.68) {
        const target = candidates[Math.floor(this.random() * candidates.length)];
        scheduled.add(`${target.column},${target.row}`);
        targets.push(target);
      }
    }

    targets.forEach(({ column, row }) => this.ignite(column, row));
  }
}

const wildfire = new WildfireSimulation(forestMap);

function renderLevelPresentation() {
  const settings = LEVEL_CONFIGS[currentLevel];
  document.querySelector("#operation-name").textContent = settings.operationName;
  document.querySelector("#map-title").textContent = settings.mapName;
  document.querySelector("#map-alert-title").textContent = settings.alertTitle;
  document.querySelector("#map-alert-detail").textContent = settings.alertDetail;
  canvas.setAttribute(
    "aria-label",
    `Tactical ${settings.mapName} map with opposing fire fronts, evacuation starts, safe zones, and evacuation routes`,
  );
}

function loadLevel(level) {
  const settings = LEVEL_CONFIGS[level];
  if (!settings) {
    throw new RangeError(`Unknown game level: ${level}`);
  }

  currentLevel = level;
  Object.assign(forestMap, createForestMap(level));
  availableFirebreakResources = settings.firebreakResources;
  missionDurationSeconds = settings.missionDurationSeconds;
  remainingMissionTime = missionDurationSeconds;
  lastRenderedRemainingSeconds = missionDurationSeconds;
  evacuationRoutes.clear();
  pendingEvacuationStart = null;
  selectedCell = null;
  hoveredCell = null;
  selectedTool = "inspect";
  wildfire.configureForLevel();
  document.querySelectorAll("[data-map-tool]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.mapTool === selectedTool));
  });
  renderLevelPresentation();
  renderFirebreakStock();
  renderTutorial();

  const status = document.querySelector("#map-interaction-status");
  status.textContent = window.firebreakGame.state === GAME_STATES.PLAYING
    ? `Level ${level} deployed · ${settings.alertDetail}.`
    : "Inspect selected · Start the mission to interact with the map.";
  status.dataset.feedback = "info";
  resizeCanvas();
}

function getCanvasLogicalSize() {
  const bounds = canvas.getBoundingClientRect();
  const zoomScale = mapZoomPercent / 100;
  return {
    width: bounds.width / zoomScale,
    height: bounds.height / zoomScale,
  };
}

function resizeCanvas() {
  const { width, height } = getCanvasLogicalSize();
  if (width <= 0 || height <= 0) {
    return;
  }

  const pixelRatio = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * pixelRatio);
  const pixelHeight = Math.round(height * pixelRatio);

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  drawForest(width, height);
}

function drawForest(width, height) {
  const cellWidth = width / forestMap.columns;
  const cellHeight = height / forestMap.rows;

  context.clearRect(0, 0, width, height);

  forestMap.cells.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      drawCell(cell, columnIndex * cellWidth, rowIndex * cellHeight, cellWidth, cellHeight);
    });
  });

  drawFireSpread(cellWidth, cellHeight);
  drawTrailNetwork(cellWidth, cellHeight);
  drawFirebreakNetwork(cellWidth, cellHeight);
  drawCellGrid(width, height, cellWidth, cellHeight);
  drawPlacedFirebreaks(cellWidth, cellHeight);
  drawSafeZones(cellWidth, cellHeight);
  drawBurningCells(cellWidth, cellHeight);
  drawEvacuationRoutes(cellWidth, cellHeight);
  drawEvacuationStarts(cellWidth, cellHeight);
  drawEvacuationPoints(cellWidth, cellHeight);
  drawCommander(cellWidth, cellHeight);
  drawCellIndicators(cellWidth, cellHeight);
}

function drawCell(cell, x, y, width, height) {
  const random = createRandom(cell.seed);
  const palette = {
    [CELL_TYPES.GRASS]: ["#4c7647", "#527b49", "#587e4a", "#4b7245"],
    [CELL_TYPES.FOREST]: ["#315a3b", "#355f3e", "#396342", "#32583a"],
    [CELL_TYPES.TRAIL]: ["#8e784f", "#977f52", "#927b50"],
    [CELL_TYPES.FIREBREAK]: ["#696849", "#706e4c", "#74704d"],
    [CELL_TYPES.SAFE_ZONE]: ["#426b57", "#47715b", "#4a735d"],
  };
  const shades = palette[cell.type];

  context.fillStyle = shades[Math.floor(cell.variation * shades.length)];
  context.fillRect(x, y, width + 0.5, height + 0.5);

  if (cell.type === CELL_TYPES.GRASS || cell.type === CELL_TYPES.FOREST) {
    drawCellGrass(x, y, width, height, cell.type === CELL_TYPES.FOREST ? 2 : 4, random);
  }

  if (cell.type === CELL_TYPES.FOREST) {
    drawCellTrees(cell, x, y, width, height, random);
  } else if (cell.type === CELL_TYPES.GRASS && cell.hasRock) {
    drawRock(x + width * (0.32 + random() * 0.35), y + height * 0.66, Math.min(width, height) * 0.11, random());
  }
}

function drawCellGrass(x, y, width, height, bladeCount, random) {
  const size = Math.min(width, height);
  for (let index = 0; index < bladeCount; index += 1) {
    const bladeX = x + random() * width;
    const bladeY = y + random() * height;
    const bladeHeight = size * (0.06 + random() * 0.08);

    context.strokeStyle = random() > 0.5 ? "rgb(173 198 118 / 53%)" : "rgb(34 78 48 / 58%)";
    context.lineWidth = Math.max(0.6, size * 0.022);
    context.beginPath();
    context.moveTo(bladeX, bladeY);
    context.lineTo(bladeX + (random() - 0.5) * bladeHeight, bladeY - bladeHeight);
    context.stroke();
  }
}

function drawCellTrees(cell, x, y, width, height, random) {
  const size = Math.min(width, height);
  const treeSpots = cell.treeCount > 1 ? [[0.32, 0.64], [0.69, 0.7]] : [[0.5, 0.69]];

  treeSpots.forEach(([offsetX, offsetY]) => {
    drawPine(
      x + width * offsetX,
      y + height * offsetY,
      size * (0.15 + random() * 0.035),
      Math.floor(random() * 4),
    );
  });

  if (cell.hasBush) {
    drawBush(x + width * 0.76, y + height * 0.83, size * 0.1, random());
  }
  if (cell.hasRock) {
    drawRock(x + width * 0.23, y + height * 0.83, size * 0.075, random());
  }
}

function drawPine(x, y, size, shade) {
  const foliage = ["#294d35", "#31583a", "#385f3e", "#426741"];
  const color = foliage[shade];

  context.fillStyle = "rgb(22 40 27 / 24%)";
  context.beginPath();
  context.ellipse(x + size * 0.13, y + size * 0.77, size * 0.86, size * 0.27, 0, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#755b3c";
  context.fillRect(x - size * 0.09, y + size * 0.32, size * 0.18, size * 0.66);

  context.fillStyle = color;
  context.beginPath();
  context.moveTo(x, y - size * 1.2);
  context.lineTo(x - size * 0.83, y + size * 0.62);
  context.quadraticCurveTo(x, y + size * 0.86, x + size * 0.83, y + size * 0.62);
  context.closePath();
  context.fill();

  context.fillStyle = shade % 2 === 0 ? "#426b43" : "#477148";
  context.beginPath();
  context.moveTo(x, y - size * 0.94);
  context.lineTo(x - size * 0.59, y + size * 0.08);
  context.quadraticCurveTo(x, y + size * 0.29, x + size * 0.59, y + size * 0.08);
  context.closePath();
  context.fill();

  context.fillStyle = "rgb(177 199 117 / 20%)";
  context.beginPath();
  context.moveTo(x, y - size * 1.13);
  context.lineTo(x - size * 0.11, y - size * 0.15);
  context.lineTo(x - size * 0.4, y + size * 0.43);
  context.lineTo(x - size * 0.24, y - size * 0.22);
  context.closePath();
  context.fill();
}

function drawBush(x, y, size, variation) {
  const greens = ["#456c3d", "#527746", "#3c633b", "#60804a"];
  context.fillStyle = "rgb(24 42 28 / 25%)";
  context.beginPath();
  context.ellipse(x + size * 0.12, y + size * 0.38, size * 1.1, size * 0.38, 0, 0, Math.PI * 2);
  context.fill();

  for (let index = 0; index < 4; index += 1) {
    context.fillStyle = greens[(Math.floor(variation * greens.length) + index) % greens.length];
    context.beginPath();
    context.arc(x + (index - 1.5) * size * 0.34, y + (index % 2) * size * 0.12, size * (0.48 + (index % 2) * 0.08), 0, Math.PI * 2);
    context.fill();
  }

  context.fillStyle = "rgb(174 198 118 / 34%)";
  context.beginPath();
  context.arc(x - size * 0.25, y - size * 0.15, size * 0.12, 0, Math.PI * 2);
  context.fill();
}

function drawRock(x, y, size, variation) {
  context.fillStyle = "rgb(22 34 27 / 27%)";
  context.beginPath();
  context.ellipse(x + size * 0.14, y + size * 0.56, size * 1.1, size * 0.38, 0, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = variation > 0.5 ? "#858875" : "#777d70";
  context.beginPath();
  context.moveTo(x - size, y + size * 0.25);
  context.lineTo(x - size * 0.55, y - size * 0.5);
  context.lineTo(x + size * 0.15, y - size * 0.72);
  context.lineTo(x + size, y - size * 0.1);
  context.lineTo(x + size * 0.72, y + size * 0.48);
  context.lineTo(x - size * 0.55, y + size * 0.55);
  context.closePath();
  context.fill();

  context.fillStyle = "rgb(220 219 188 / 28%)";
  context.beginPath();
  context.moveTo(x - size * 0.55, y - size * 0.36);
  context.lineTo(x + size * 0.12, y - size * 0.58);
  context.lineTo(x - size * 0.08, y - size * 0.12);
  context.closePath();
  context.fill();
}

function drawTrailNetwork(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);
  context.lineCap = "round";
  context.lineJoin = "round";
  traceCellNetwork(CELL_TYPES.TRAIL, cellWidth, cellHeight);
  context.strokeStyle = "#5a4e37";
  context.lineWidth = size * 0.88;
  context.stroke();

  traceCellNetwork(CELL_TYPES.TRAIL, cellWidth, cellHeight);
  context.strokeStyle = "#a18a59";
  context.lineWidth = size * 0.67;
  context.stroke();

  traceCellNetwork(CELL_TYPES.TRAIL, cellWidth, cellHeight);
  context.strokeStyle = "rgb(219 201 148 / 45%)";
  context.lineWidth = Math.max(1, size * 0.045);
  context.stroke();
}

function drawFirebreakNetwork(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);
  context.lineCap = "round";
  context.lineJoin = "round";
  traceCellNetwork(CELL_TYPES.FIREBREAK, cellWidth, cellHeight);
  context.strokeStyle = "#555940";
  context.lineWidth = size * 0.82;
  context.stroke();

  traceCellNetwork(CELL_TYPES.FIREBREAK, cellWidth, cellHeight);
  context.setLineDash([size * 0.16, size * 0.13]);
  context.strokeStyle = "#d7c783";
  context.lineWidth = Math.max(1.5, size * 0.12);
  context.stroke();
  context.setLineDash([]);
}

function drawPlacedFirebreaks(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);

  forestMap.cells.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      if (!cell.playerPlacedFirebreak) {
        return;
      }

      const x = columnIndex * cellWidth;
      const y = rowIndex * cellHeight;
      const inset = Math.max(1, size * 0.1);
      const startX = x + cellWidth * 0.24;
      const startY = y + cellHeight * 0.76;
      const endX = x + cellWidth * 0.76;
      const endY = y + cellHeight * 0.24;

      context.fillStyle = "rgb(238 210 128 / 19%)";
      context.fillRect(x + inset, y + inset, cellWidth - inset * 2, cellHeight - inset * 2);
      context.strokeStyle = "#f1d98f";
      context.lineWidth = Math.max(1.5, size * 0.07);
      context.strokeRect(x + inset, y + inset, cellWidth - inset * 2, cellHeight - inset * 2);

      context.lineCap = "round";
      context.beginPath();
      context.moveTo(startX, startY);
      context.lineTo(endX, endY);
      context.strokeStyle = "#3e3d2b";
      context.lineWidth = Math.max(3, size * 0.23);
      context.stroke();

      context.beginPath();
      context.moveTo(startX, startY);
      context.lineTo(endX, endY);
      context.setLineDash([size * 0.14, size * 0.09]);
      context.strokeStyle = "#f3dc91";
      context.lineWidth = Math.max(1.5, size * 0.075);
      context.stroke();
      context.setLineDash([]);

      if (typeof cell.firebreakPlacedAt === "number" && !prefersReducedMotion) {
        const age = wildfire.elapsed - cell.firebreakPlacedAt;
        if (age >= 0 && age < 0.85) {
          const progress = age / 0.85;
          const expansion = size * progress * 0.16;
          context.strokeStyle = `rgb(255 236 171 / ${Math.round((1 - progress) * 90)}%)`;
          context.lineWidth = Math.max(1, size * 0.12 * (1 - progress));
          context.strokeRect(
            x + inset - expansion,
            y + inset - expansion,
            cellWidth - inset * 2 + expansion * 2,
            cellHeight - inset * 2 + expansion * 2,
          );
        }
      }
    });
  });
}

function traceCellNetwork(type, cellWidth, cellHeight) {
  const connections = [[1, 0], [0, 1], [1, 1], [-1, 1]];
  context.beginPath();

  forestMap.cells.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      if (cell.type !== type) {
        return;
      }

      connections.forEach(([offsetX, offsetY]) => {
        const nextRow = rowIndex + offsetY;
        const nextColumn = columnIndex + offsetX;
        if (nextRow < 0 || nextRow >= forestMap.rows || nextColumn < 0 || nextColumn >= forestMap.columns) {
          return;
        }
        if (forestMap.cells[nextRow][nextColumn].type !== type) {
          return;
        }

        context.moveTo((columnIndex + 0.5) * cellWidth, (rowIndex + 0.5) * cellHeight);
        context.lineTo((nextColumn + 0.5) * cellWidth, (nextRow + 0.5) * cellHeight);
      });
    });
  });
}

function drawSafeZones(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);
  context.textAlign = "center";
  context.textBaseline = "middle";

  forestMap.safeZones.forEach((zone) => {
    const x = zone.column * cellWidth;
    const y = zone.row * cellHeight;
    const width = zone.columns * cellWidth;
    const height = zone.rows * cellHeight;
    const centerX = x + width / 2;

    context.strokeStyle = "rgb(158 210 174 / 85%)";
    context.lineWidth = Math.max(1, size * 0.055);
    context.strokeRect(x + 1, y + 1, width - 2, height - 2);

    context.fillStyle = "rgb(20 46 39 / 78%)";
    context.fillRect(centerX - width * 0.43, y + size * 0.15, width * 0.86, size * 0.38);
    context.fillStyle = "#e0ebd0";
    context.font = `700 ${Math.max(5, Math.min(size * 0.25, width * 0.1))}px Segoe UI, sans-serif`;
    context.fillText(zone.label, centerX, y + size * 0.34);
  });
}

function drawFireSpread(cellWidth, cellHeight) {
  forestMap.cells.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      if (!cell.fire) {
        return;
      }

      const x = columnIndex * cellWidth;
      const y = rowIndex * cellHeight;
      if (cell.fire.status === "burned") {
        context.fillStyle = "rgb(45 39 31 / 72%)";
        context.fillRect(x, y, cellWidth, cellHeight);
        return;
      }
      if (cell.fire.status === "quenched") {
        context.fillStyle = "rgb(62 133 153 / 38%)";
        context.fillRect(x, y, cellWidth, cellHeight);
        context.strokeStyle = "rgb(164 216 226 / 78%)";
        context.lineWidth = Math.max(1, Math.min(cellWidth, cellHeight) * 0.06);
        context.beginPath();
        context.arc(x + cellWidth / 2, y + cellHeight / 2, Math.min(cellWidth, cellHeight) * 0.2, 0, Math.PI * 2);
        context.stroke();
        return;
      }

      context.fillStyle = "rgb(218 83 43 / 23%)";
      context.fillRect(x, y, cellWidth, cellHeight);

      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          const neighbor = forestMap.cells[rowIndex + offsetY] &&
            forestMap.cells[rowIndex + offsetY][columnIndex + offsetX];
          if (!neighbor || neighbor.type !== CELL_TYPES.FOREST || neighbor.fire) {
            continue;
          }
          context.fillStyle = "rgb(232 107 48 / 7%)";
          context.fillRect(
            (columnIndex + offsetX) * cellWidth,
            (rowIndex + offsetY) * cellHeight,
            cellWidth,
            cellHeight,
          );
        }
      }
    });
  });
}

function drawBurningCells(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);

  forestMap.cells.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      if (!cell.fire || cell.fire.status !== "burning") {
        return;
      }

      const centerX = (columnIndex + 0.5) * cellWidth;
      const centerY = (rowIndex + 0.5) * cellHeight;
      const pulse = prefersReducedMotion ? 0 : Math.sin(wildfire.elapsed * 8 + cell.fire.flicker);
      const flameSize = size * (cell.fire.intensity === "high" ? 0.55 : 0.45) * (1 + pulse * 0.1);
      const glow = context.createRadialGradient(centerX, centerY, size * 0.08, centerX, centerY, size * 1.05);
      glow.addColorStop(0, "rgb(246 119 51 / 58%)");
      glow.addColorStop(1, "rgb(246 119 51 / 0%)");
      context.fillStyle = glow;
      context.beginPath();
      context.arc(centerX, centerY, size * 1.05, 0, Math.PI * 2);
      context.fill();

      context.fillStyle = "#e85d32";
      context.beginPath();
      context.moveTo(centerX, centerY + flameSize * 0.55);
      context.bezierCurveTo(centerX - flameSize * 0.7, centerY + flameSize * 0.08, centerX - flameSize * 0.16, centerY - flameSize * (0.42 + pulse * 0.05), centerX, centerY - flameSize * 0.72);
      context.bezierCurveTo(centerX + flameSize * 0.1, centerY - flameSize * 0.26, centerX + flameSize * 0.72, centerY - flameSize * 0.1, centerX + flameSize * 0.42, centerY + flameSize * 0.48);
      context.quadraticCurveTo(centerX + flameSize * 0.12, centerY + flameSize * 0.72, centerX, centerY + flameSize * 0.55);
      context.fill();

      context.fillStyle = "#ffd27a";
      context.beginPath();
      context.moveTo(centerX, centerY + flameSize * 0.36);
      context.quadraticCurveTo(centerX - flameSize * 0.34, centerY + flameSize * 0.02, centerX, centerY - flameSize * 0.3);
      context.quadraticCurveTo(centerX + flameSize * 0.3, centerY + flameSize * 0.04, centerX, centerY + flameSize * 0.36);
      context.fill();

      if (cell.fire.isOrigin) {
        drawFeatureLabel(centerX, centerY - flameSize * 0.95, "FIRE", "#4b251c", "#ffd1a0", size);
      }
    });
  });
}

function drawEvacuationPoints(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);

  forestMap.evacuationPoints.forEach((point) => {
    const centerX = (point.column + 0.5) * cellWidth;
    const centerY = (point.row + 0.5) * cellHeight;
    const radius = size * 0.27;

    context.fillStyle = "rgb(14 32 38 / 88%)";
    context.strokeStyle = "#8ec9d7";
    context.lineWidth = Math.max(1, size * 0.06);
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.fill();
    context.stroke();

    context.fillStyle = "#d7f0ef";
    context.font = `800 ${Math.max(7, size * 0.34)}px Segoe UI, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("E", centerX, centerY + 0.5);
    drawFeatureLabel(centerX, centerY + size * 0.58, point.label, "#15313a", "#c5e8e8", size);
  });
}

function drawEvacuationRoutes(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);
  const status = document.querySelector("#map-interaction-status");

  evacuationRoutes.forEach((route) => {
    const start = EVACUATION_STARTS.find((point) => point.id === route.startId);
    if (!start || !route.path.length) {
      return;
    }

    const pathIsBlocked = route.path.some(({ column, row }) =>
      isCellBurning(forestMap.cells[row][column]),
    );
    if (pathIsBlocked || !route.isValid) {
      const zone = forestMap.safeZones[route.safeZoneIndex];
      const wasValid = route.isValid;
      const previousPath = route.path;
      const alternatePath = findEvacuationPath(start, route.safeZoneIndex);

      if (alternatePath) {
        route.path = alternatePath;
        route.isValid = true;
        if (!wasValid || !sameEvacuationPath(previousPath, alternatePath)) {
          status.textContent = wasValid
            ? `Route diverted around fire · ${start.label} → ${zone.label}.`
            : `Route restored · ${start.label} → ${zone.label}.`;
          status.dataset.feedback = "success";
          renderHud();
        }
      } else if (wasValid) {
        route.isValid = false;
        status.textContent = `Route at risk · Fire blocks ${start.label} → ${zone.label}.`;
        status.dataset.feedback = "warning";
        renderHud();
      }
    }

    const routeColor = route.isValid ? "#a7f2cb" : "#ff716e";
    const pathStart = route.path[0];
    const pathEnd = route.path[route.path.length - 1];
    const previousCell = route.path[route.path.length - 2] || pathStart;
    const destinationX = (pathEnd.column + 0.5) * cellWidth;
    const destinationY = (pathEnd.row + 0.5) * cellHeight;
    const previousX = (previousCell.column + 0.5) * cellWidth;
    const previousY = (previousCell.row + 0.5) * cellHeight;
    const angle = Math.atan2(destinationY - previousY, destinationX - previousX);
    const arrowSize = size * 0.28;

    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    route.path.forEach((cell, index) => {
      const x = (cell.column + 0.5) * cellWidth;
      const y = (cell.row + 0.5) * cellHeight;
      if (index === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    });
    context.strokeStyle = "rgb(15 35 30 / 88%)";
    context.lineWidth = Math.max(3, size * 0.2);
    context.setLineDash([]);
    context.stroke();

    context.beginPath();
    route.path.forEach((cell, index) => {
      const x = (cell.column + 0.5) * cellWidth;
      const y = (cell.row + 0.5) * cellHeight;
      if (index === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    });
    context.strokeStyle = routeColor;
    context.lineWidth = Math.max(2, size * 0.1);
    context.setLineDash([size * 0.3, size * 0.15]);
    context.lineDashOffset = prefersReducedMotion ? 0 : -wildfire.elapsed * size * 0.72;
    context.stroke();
    context.setLineDash([]);
    context.lineDashOffset = 0;

    context.fillStyle = routeColor;
    context.beginPath();
    context.moveTo(destinationX, destinationY);
    context.lineTo(
      destinationX - Math.cos(angle - Math.PI / 6) * arrowSize,
      destinationY - Math.sin(angle - Math.PI / 6) * arrowSize,
    );
    context.lineTo(
      destinationX - Math.cos(angle + Math.PI / 6) * arrowSize,
      destinationY - Math.sin(angle + Math.PI / 6) * arrowSize,
    );
    context.closePath();
    context.fill();
  });
}

function drawEvacuationStarts(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);

  EVACUATION_STARTS.forEach((start) => {
    const centerX = (start.column + 0.5) * cellWidth;
    const centerY = (start.row + 0.5) * cellHeight;
    const radius = size * 0.29;
    const isPending = pendingEvacuationStart && pendingEvacuationStart.id === start.id;

    context.fillStyle = "rgb(18 46 42 / 94%)";
    context.strokeStyle = isPending ? "#f5dc88" : "#91d8bd";
    context.lineWidth = Math.max(1.5, size * 0.07);
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.fill();
    context.stroke();

    context.fillStyle = "#e0fff0";
    context.font = `800 ${Math.max(7, size * 0.34)}px Segoe UI, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("S", centerX, centerY + 0.5);
    drawFeatureLabel(centerX, centerY + size * 0.6, start.label, "#17382f", "#d0f5e3", size);
  });
}

function drawCommander(cellWidth, cellHeight) {
  const size = Math.min(cellWidth, cellHeight);
  const centerX = (forestMap.commander.column + 0.5) * cellWidth;
  const centerY = (forestMap.commander.row + 0.5) * cellHeight;
  const unitSize = size * 0.42;

  context.strokeStyle = "rgb(241 198 111 / 82%)";
  context.lineWidth = Math.max(1, size * 0.045);
  context.setLineDash([size * 0.1, size * 0.1]);
  context.beginPath();
  context.arc(centerX, centerY, unitSize * 1.14, 0, Math.PI * 2);
  context.stroke();
  context.setLineDash([]);

  context.fillStyle = "rgb(20 32 25 / 45%)";
  context.beginPath();
  context.ellipse(centerX, centerY + unitSize * 0.63, unitSize * 0.68, unitSize * 0.25, 0, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#d6a94f";
  context.fillRect(centerX - unitSize * 0.28, centerY - unitSize * 0.04, unitSize * 0.56, unitSize * 0.58);
  context.fillStyle = "#263c2d";
  context.fillRect(centerX - unitSize * 0.33, centerY + unitSize * 0.42, unitSize * 0.25, unitSize * 0.3);
  context.fillRect(centerX + unitSize * 0.08, centerY + unitSize * 0.42, unitSize * 0.25, unitSize * 0.3);

  context.fillStyle = "#d5ad84";
  context.beginPath();
  context.arc(centerX, centerY - unitSize * 0.3, unitSize * 0.24, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#51663c";
  context.beginPath();
  context.ellipse(centerX, centerY - unitSize * 0.39, unitSize * 0.3, unitSize * 0.15, 0, Math.PI, Math.PI * 2);
  context.fill();

  drawFeatureLabel(centerX, centerY + unitSize * 1.08, "CMD", "#392e1c", "#f4d993", size);
}

function drawFeatureLabel(centerX, centerY, label, background, foreground, size) {
  const fontSize = Math.max(5, size * 0.22);
  const labelWidth = size * (label.length > 7 ? 1.35 : 0.9);
  const labelHeight = Math.max(8, size * 0.34);

  context.fillStyle = background;
  context.fillRect(centerX - labelWidth / 2, centerY - labelHeight / 2, labelWidth, labelHeight);
  context.fillStyle = foreground;
  context.font = `700 ${fontSize}px Segoe UI, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, centerX, centerY);
}

function drawCellGrid(width, height, cellWidth, cellHeight) {
  if (mapDisplayMode === "terrain") {
    return;
  }

  context.strokeStyle = "rgb(209 222 190 / 38%)";
  context.lineWidth = Math.max(0.65, Math.min(cellWidth, cellHeight) * 0.025);
  context.beginPath();

  for (let column = 0; column <= forestMap.columns; column += 1) {
    const x = column * cellWidth;
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let row = 0; row <= forestMap.rows; row += 1) {
    const y = row * cellHeight;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();
}

function drawCellIndicators(cellWidth, cellHeight) {
  if (hoveredCell) {
    const cell = forestMap.cells[hoveredCell.row][hoveredCell.column];
    let fill = "rgb(226 238 205 / 8%)";
    let outline = "rgb(224 234 203 / 78%)";
    if (selectedTool === "firebreak") {
      const canPlace = availableFirebreakResources > 0 && canPlaceFirebreak(cell);
      fill = canPlace ? "rgb(210 194 113 / 14%)" : "rgb(224 109 91 / 13%)";
      outline = canPlace ? "#e7d082" : "#e58b78";
    } else if (selectedTool === "water") {
      const canWater = cell.fire && cell.fire.status === "burning";
      fill = canWater ? "rgb(118 193 211 / 16%)" : "rgb(224 109 91 / 13%)";
      outline = canWater ? "#91d1df" : "#e58b78";
    } else if (selectedTool === "evacuation-route") {
      const hoveredStart = getEvacuationStartAt(hoveredCell);
      const safeZoneIndex = getSafeZoneIndexAt(hoveredCell);
      const isValidTarget = pendingEvacuationStart
        ? Boolean(
          (hoveredStart && !isCellBurning(forestMap.cells[hoveredStart.row][hoveredStart.column])) ||
          (safeZoneIndex !== -1 && findEvacuationPath(pendingEvacuationStart, safeZoneIndex)),
        )
        : Boolean(hoveredStart && !isCellBurning(forestMap.cells[hoveredStart.row][hoveredStart.column]));
      fill = isValidTarget ? "rgb(118 211 177 / 16%)" : "rgb(224 109 91 / 13%)";
      outline = isValidTarget ? "#a7f2cb" : "#e58b78";
    }

    context.fillStyle = fill;
    context.fillRect(hoveredCell.column * cellWidth, hoveredCell.row * cellHeight, cellWidth, cellHeight);
    context.strokeStyle = outline;
    context.lineWidth = Math.max(1.2, Math.min(cellWidth, cellHeight) * 0.045);
    context.setLineDash([Math.min(cellWidth, cellHeight) * 0.16, Math.min(cellWidth, cellHeight) * 0.1]);
    context.strokeRect(
      hoveredCell.column * cellWidth + 1,
      hoveredCell.row * cellHeight + 1,
      cellWidth - 2,
      cellHeight - 2,
    );
    context.setLineDash([]);
  }

  if (selectedCell) {
    context.fillStyle = "rgb(246 215 129 / 12%)";
    context.fillRect(selectedCell.column * cellWidth, selectedCell.row * cellHeight, cellWidth, cellHeight);
    context.strokeStyle = "#f3d27e";
    context.lineWidth = Math.max(2, Math.min(cellWidth, cellHeight) * 0.08);
    context.strokeRect(
      selectedCell.column * cellWidth + 1.5,
      selectedCell.row * cellHeight + 1.5,
      cellWidth - 3,
      cellHeight - 3,
    );
  }
}

const TOOL_LABELS = Object.freeze({
  inspect: "Inspect",
  firebreak: "Firebreak",
  water: "Water drop",
  "evacuation-route": "Evacuation route",
});
const TOOL_INSTRUCTIONS = Object.freeze({
  inspect: "Tap a cell to inspect its terrain and fire status.",
  firebreak: "Tap a grass or forest cell to clear a firebreak.",
  water: "Tap a burning cell to extinguish it.",
  "evacuation-route": "Tap a marked start, then a safe zone to plot a route.",
});
const TUTORIAL_COPY = Object.freeze({
  firebreak: {
    progress: "LEVEL 1 · STEP 1 OF 3",
    title: "Place your first firebreak",
    instruction: "Select Firebreak, then place it on a non-burning grass or forest cell.",
    marker: "1 / 3",
  },
  route: {
    progress: "LEVEL 1 · STEP 2 OF 3",
    title: "Create an evacuation route",
    instruction: "Select Route, tap a marked START point, then tap a Safe Zone.",
    marker: "2 / 3",
  },
  level1Containment: {
    progress: "LEVEL 1 · STEP 3 OF 3",
    title: "Contain the wildfire",
    instruction: "Use Water Drop to extinguish every active flame. Keep your evacuation route safe.",
    marker: "3 / 3",
  },
  level2Firebreak: {
    progress: "LEVEL 2 · STEP 1 OF 3",
    title: "Slow both advancing fronts",
    instruction: "Place a firebreak on a clear grass or forest cell to cut off the spreading fire.",
    marker: "1 / 3",
  },
  level2Routes: {
    progress: "LEVEL 2 · STEP 2 OF 3",
    title: "Secure both evacuation routes",
    instruction: "Connect START 01 and START 02 to safe zones. Keep both routes clear of fire.",
    marker: "2 / 3",
  },
  level2Containment: {
    progress: "LEVEL 2 · STEP 3 OF 3",
    title: "Contain both fire fronts",
    instruction: "Use Water Drop to extinguish every active flame while keeping both evacuation routes safe.",
    marker: "3 / 3",
  },
});
const TERRAIN_LABELS = Object.freeze({
  [CELL_TYPES.GRASS]: "Grass",
  [CELL_TYPES.FOREST]: "Forest",
  [CELL_TYPES.TRAIL]: "Trail",
  [CELL_TYPES.FIREBREAK]: "Firebreak",
  [CELL_TYPES.SAFE_ZONE]: "Safe zone",
});

function setupMapInteractions() {
  const board = document.querySelector(".game__board");
  const status = document.querySelector("#map-interaction-status");
  const buttons = Array.from(document.querySelectorAll("[data-map-tool]"));
  renderFirebreakStock();

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const tool = button.dataset.mapTool;
      if (!TOOL_LABELS[tool]) {
        throw new Error(`Unknown map tool: ${tool}`);
      }

      selectedTool = tool;
      pendingEvacuationStart = null;
      buttons.forEach((toolButton) => {
        toolButton.setAttribute("aria-pressed", String(toolButton === button));
      });
      const startHint = window.firebreakGame.state === GAME_STATES.PLAYING ? "" : " Start the mission to interact.";
      const resourceHint = tool === "firebreak" ? ` ${availableFirebreakResources} barriers available.` : "";
      status.textContent = `${TOOL_LABELS[tool]} selected ·${resourceHint} ${TOOL_INSTRUCTIONS[tool]}${startHint}`;
      status.dataset.feedback = "info";
      drawCurrentMap();
    });
  });

  board.addEventListener("click", (event) => {
    if (
      window.firebreakGame.state !== GAME_STATES.PLAYING ||
      event.button !== 0 ||
      event.target.closest("#game-state-screen")
    ) {
      return;
    }

    const cellPosition = getCellAtPointer(event);
    if (!cellPosition) {
      return;
    }

    selectedCell = cellPosition;
    hoveredCell = null;
    const cell = forestMap.cells[cellPosition.row][cellPosition.column];
    applySelectedTool(cell, cellPosition, status);
    drawCurrentMap();
  });

  board.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || window.firebreakGame.state !== GAME_STATES.PLAYING) {
      return;
    }

    const nextHover = getCellAtPointer(event);
    if (sameCell(hoveredCell, nextHover)) {
      return;
    }
    hoveredCell = nextHover;
    drawCurrentMap();
  });

  board.addEventListener("pointerleave", () => {
    if (!hoveredCell) {
      return;
    }
    hoveredCell = null;
    if (window.firebreakGame.state === GAME_STATES.PLAYING) {
      drawCurrentMap();
    }
  });
}

function renderTutorial() {
  const card = document.querySelector("#tutorial-card");
  if (window.firebreakGame.state !== GAME_STATES.PLAYING) {
    card.hidden = true;
    return;
  }

  const copy = TUTORIAL_COPY[tutorialStep];
  card.hidden = false;
  document.querySelector("#tutorial-progress").textContent = copy.progress;
  document.querySelector("#tutorial-title").textContent = copy.title;
  document.querySelector("#tutorial-instruction").textContent = copy.instruction;
  document.querySelector("#tutorial-step-marker").textContent = copy.marker;
}

function advanceTutorial(action) {
  if (tutorialStep === "firebreak" && action === "firebreak") {
    tutorialStep = "route";
  } else if (tutorialStep === "route" && action === "route") {
    tutorialStep = "level1Containment";
  } else if (tutorialStep === "level2Firebreak" && action === "firebreak") {
    tutorialStep = "level2Routes";
  } else if (
    tutorialStep === "level2Routes" &&
    action === "route" &&
    EVACUATION_STARTS.every((start) => {
      const route = evacuationRoutes.get(start.id);
      return route && route.isValid;
    })
  ) {
    tutorialStep = "level2Containment";
  } else {
    return;
  }
  renderTutorial();
  checkLevelVictory();
}

function checkLevelVictory() {
  if (window.firebreakGame.state !== GAME_STATES.PLAYING) {
    return false;
  }

  const containmentStep = currentLevel === 1 ? "level1Containment" : "level2Containment";
  if (tutorialStep !== containmentStep) {
    return false;
  }

  const hasFirebreak = forestMap.cells.some((row) =>
    row.some((cell) => cell.playerPlacedFirebreak),
  );
  if (!hasFirebreak) {
    return false;
  }

  const routesSecured = currentLevel === 1
    ? Array.from(evacuationRoutes.values()).some((route) => route.isValid)
    : EVACUATION_STARTS.every((start) => {
      const route = evacuationRoutes.get(start.id);
      return route && route.isValid;
    });
  const fireContained = forestMap.cells.every((row) =>
    row.every((cell) => !isCellBurning(cell)),
  );
  if (!routesSecured || !fireContained) {
    return false;
  }

  window.firebreakGame.completeLevel();
  return true;
}

function checkLevelFailure() {
  if (window.firebreakGame.state !== GAME_STATES.PLAYING) {
    return false;
  }

  const hasFirebreak = forestMap.cells.some((row) =>
    row.some((cell) => cell.playerPlacedFirebreak),
  );
  if (availableFirebreakResources === 0 && !hasFirebreak) {
    window.firebreakGame.gameOver("firebreak");
    return true;
  }

  const lostStarts = EVACUATION_STARTS.filter((start) => {
    const cell = forestMap.cells[start.row][start.column];
    return cell.fire && cell.fire.status === "burned";
  });
  const evacuationObjectiveLost = currentLevel === 1
    ? lostStarts.length === EVACUATION_STARTS.length
    : lostStarts.length > 0;
  if (evacuationObjectiveLost) {
    window.firebreakGame.gameOver("evacuation");
    return true;
  }

  return false;
}

function getCellAtPointer(event) {
  const bounds = canvas.getBoundingClientRect();
  const x = event.clientX - bounds.left;
  const y = event.clientY - bounds.top;

  if (bounds.width <= 0 || bounds.height <= 0 || x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) {
    return null;
  }

  return {
    column: Math.floor((x / bounds.width) * forestMap.columns),
    row: Math.floor((y / bounds.height) * forestMap.rows),
  };
}

function sameCell(first, second) {
  return first === second || (
    first &&
    second &&
    first.column === second.column &&
    first.row === second.row
  );
}

function applySelectedTool(cell, position, status) {
  const cellName = `cell ${position.column + 1}, ${position.row + 1}`;

  if (selectedTool === "evacuation-route") {
    const start = getEvacuationStartAt(position);
    if (start) {
      pendingEvacuationStart = start;
      status.textContent = `${start.label} selected · Tap a cell in a safe zone to set the destination.`;
      status.dataset.feedback = "info";
      return;
    }

    if (!pendingEvacuationStart) {
      status.textContent = "Select a marked evacuation start before choosing a safe zone.";
      status.dataset.feedback = "error";
      return;
    }

    const safeZoneIndex = getSafeZoneIndexAt(position);
    if (safeZoneIndex === -1) {
      status.textContent = "Choose a cell inside one of the marked safe zones.";
      status.dataset.feedback = "error";
      return;
    }

    const path = findEvacuationPath(pendingEvacuationStart, safeZoneIndex);
    if (!path) {
      status.textContent = `No safe route available · Fire blocks the way to ${forestMap.safeZones[safeZoneIndex].label}, or the start is burning.`;
      status.dataset.feedback = "error";
      return;
    }

    const isNewRoute = !evacuationRoutes.has(pendingEvacuationStart.id);
    evacuationRoutes.set(pendingEvacuationStart.id, {
      startId: pendingEvacuationStart.id,
      safeZoneIndex,
      path,
      isValid: true,
    });
    const pointsEarned = isNewRoute ? SCORE_REWARDS.EVACUATION_ROUTE : 0;
    missionScore += pointsEarned;
    renderHud();
    const rewardText = pointsEarned ? ` · +${pointsEarned} points` : "";
    status.textContent = `Safe route plotted · ${pendingEvacuationStart.label} → ${forestMap.safeZones[safeZoneIndex].label} · ${path.length} cells${rewardText}.`;
    status.dataset.feedback = "success";
    pendingEvacuationStart = null;
    advanceTutorial("route");
    return;
  }

  if (selectedTool === "inspect") {
    const fireStatus = cell.fire
      ? cell.fire.status === "burning" ? " · Active fire" : cell.fire.status === "burned" ? " · Burned" : " · Extinguished"
      : "";
    status.textContent = `Cell ${position.column + 1}, ${position.row + 1} · ${TERRAIN_LABELS[cell.type]}${fireStatus}`;
    status.dataset.feedback = "info";
    return;
  }

  if (selectedTool === "firebreak") {
    if (!canPlaceFirebreak(cell)) {
      status.textContent = cell.fire && cell.fire.status === "burning"
        ? "Cannot place a firebreak on an actively burning cell."
        : cell.type === CELL_TYPES.FIREBREAK
          ? "A firebreak already covers this cell."
          : "Firebreak barriers can only be placed on grass or forest cells.";
      status.dataset.feedback = "error";
      return;
    }
    if (availableFirebreakResources <= 0) {
      status.textContent = "No firebreak barriers remain. Choose another tool or start a new mission.";
      status.dataset.feedback = "error";
      return;
    }

    cell.type = CELL_TYPES.FIREBREAK;
    cell.playerPlacedFirebreak = true;
    cell.firebreakPlacedAt = wildfire.elapsed;
    delete cell.fire;
    availableFirebreakResources -= 1;
    missionScore += SCORE_REWARDS.FIREBREAK;
    renderFirebreakStock();
    status.textContent = `Firebreak barrier placed at ${cellName} · ${availableFirebreakResources} remaining · +${SCORE_REWARDS.FIREBREAK} points.`;
    status.dataset.feedback = "success";
    advanceTutorial("firebreak");
    return;
  }

  if (selectedTool === "water") {
    if (!cell.fire || cell.fire.status !== "burning") {
      status.textContent = "No active fire in that cell. Select a burning cell.";
      status.dataset.feedback = "error";
      return;
    }

    cell.fire.status = "quenched";
    cell.fire.age = 0;
    missionScore += SCORE_REWARDS.WATER_DROP;
    renderHud();
    status.textContent = `Water drop deployed · Fire extinguished at ${cellName} · +${SCORE_REWARDS.WATER_DROP} points.`;
    status.dataset.feedback = "success";
  }
}

function getEvacuationStartAt(position) {
  return EVACUATION_STARTS.find((start) =>
    start.column === position.column && start.row === position.row,
  );
}

function getSafeZoneIndexAt(position) {
  return forestMap.safeZones.findIndex((zone) =>
    position.column >= zone.column &&
    position.column < zone.column + zone.columns &&
    position.row >= zone.row &&
    position.row < zone.row + zone.rows,
  );
}

function findEvacuationPath(start, safeZoneIndex) {
  const startCell = forestMap.cells[start.row] && forestMap.cells[start.row][start.column];
  if (!startCell || isCellBurning(startCell)) {
    return null;
  }

  const startIndex = start.row * MAP_COLUMNS + start.column;
  const queue = [startIndex];
  const previousByCell = new Map([[startIndex, null]]);
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let destinationIndex = null;

  for (let queueIndex = 0; queueIndex < queue.length; queueIndex += 1) {
    const currentIndex = queue[queueIndex];
    const current = {
      column: currentIndex % MAP_COLUMNS,
      row: Math.floor(currentIndex / MAP_COLUMNS),
    };

    if (getSafeZoneIndexAt(current) === safeZoneIndex) {
      destinationIndex = currentIndex;
      break;
    }

    directions.forEach(([offsetColumn, offsetRow]) => {
      const column = current.column + offsetColumn;
      const row = current.row + offsetRow;
      if (column < 0 || column >= MAP_COLUMNS || row < 0 || row >= MAP_ROWS) {
        return;
      }

      const nextIndex = row * MAP_COLUMNS + column;
      if (previousByCell.has(nextIndex) || isCellBurning(forestMap.cells[row][column])) {
        return;
      }

      previousByCell.set(nextIndex, currentIndex);
      queue.push(nextIndex);
    });
  }

  if (destinationIndex === null) {
    return null;
  }

  const path = [];
  let currentIndex = destinationIndex;
  while (currentIndex !== null) {
    path.push({
      column: currentIndex % MAP_COLUMNS,
      row: Math.floor(currentIndex / MAP_COLUMNS),
    });
    currentIndex = previousByCell.get(currentIndex);
  }
  return path.reverse();
}

function sameEvacuationPath(firstPath, secondPath) {
  return firstPath.length === secondPath.length && firstPath.every((cell, index) =>
    cell.column === secondPath[index].column && cell.row === secondPath[index].row,
  );
}

function isCellBurning(cell) {
  return Boolean(cell && cell.fire && cell.fire.status === "burning");
}

function renderFirebreakStock() {
  const count = document.querySelector("#firebreak-stock-count");
  const button = document.querySelector('[data-map-tool="firebreak"]');
  const hudCount = document.querySelector("#hud-firebreak-resources");
  count.textContent = String(availableFirebreakResources);
  hudCount.textContent = String(availableFirebreakResources);
  button.setAttribute("aria-label", `Firebreak tool, ${availableFirebreakResources} barriers available`);
  renderHud();
}

function renderHud() {
  const remainingSeconds = Math.max(0, Math.ceil(remainingMissionTime));
  const routeList = Array.from(evacuationRoutes.values());
  const clearRoutes = routeList.filter((route) => route.isValid).length;
  const atRiskRoutes = routeList.length - clearRoutes;

  document.querySelector("#hud-level").textContent = String(currentLevel).padStart(2, "0");
  document.querySelector("#hud-score").textContent = String(missionScore).padStart(4, "0");
  document.querySelector("#hud-time-remaining").textContent = formatMissionTime(remainingSeconds);
  document.querySelector("#hud-time-remaining").dataset.urgent = String(remainingSeconds <= 30);
  document.querySelector("#mission-elapsed-time").textContent = formatMissionTime(
    missionDurationSeconds - remainingSeconds,
  );

  const routeStatus = document.querySelector("#hud-route-status");
  if (!routeList.length) {
    routeStatus.textContent = "Not set";
    routeStatus.dataset.state = "none";
  } else if (atRiskRoutes > 0 && clearRoutes > 0) {
    routeStatus.textContent = `${clearRoutes} clear · ${atRiskRoutes} at risk`;
    routeStatus.dataset.state = "warning";
  } else if (atRiskRoutes > 0) {
    routeStatus.textContent = `${atRiskRoutes} at risk`;
    routeStatus.dataset.state = "warning";
  } else {
    routeStatus.textContent = `${clearRoutes} clear`;
    routeStatus.dataset.state = "clear";
  }

  lastRenderedRemainingSeconds = remainingSeconds;
}

function formatMissionTime(totalSeconds) {
  const wholeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(wholeSeconds / 60);
  const seconds = wholeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function canPlaceFirebreak(cell) {
  return (
    (cell.type === CELL_TYPES.GRASS || cell.type === CELL_TYPES.FOREST) &&
    !(cell.fire && cell.fire.status === "burning")
  );
}

function drawCurrentMap() {
  const { width, height } = getCanvasLogicalSize();
  drawForest(width, height);
}

window.addEventListener("resize", resizeCanvas);
if ("ResizeObserver" in window) {
  const canvasResizeObserver = new ResizeObserver(resizeCanvas);
  canvasResizeObserver.observe(canvas);
}
renderLevelPresentation();
resizeCanvas();

window.firebreakGame = new GameStateManager();
window.firebreakMap = forestMap;
window.firebreakWildfire = wildfire;
setupMapInteractions();

let animationFrameId = null;
let previousFrameTime = 0;
let renderElapsed = 0;

function runMissionFrame(timestamp) {
  if (window.firebreakGame.state !== GAME_STATES.PLAYING) {
    animationFrameId = null;
    previousFrameTime = 0;
    renderElapsed = 0;
    return;
  }

  const elapsedSeconds = previousFrameTime === 0
    ? 0
    : Math.max(0, (timestamp - previousFrameTime) / 1000);
  const deltaTime = Math.min(elapsedSeconds, 0.1);
  previousFrameTime = timestamp;
  remainingMissionTime = Math.max(0, remainingMissionTime - elapsedSeconds);
  if (Math.ceil(remainingMissionTime) !== lastRenderedRemainingSeconds) {
    renderHud();
  }
  if (remainingMissionTime === 0) {
    renderHud();
    window.firebreakGame.gameOver("time");
    animationFrameId = null;
    previousFrameTime = 0;
    renderElapsed = 0;
    return;
  }

  wildfire.update(deltaTime);
  if (checkLevelFailure()) {
    animationFrameId = null;
    previousFrameTime = 0;
    renderElapsed = 0;
    return;
  }
  renderElapsed += deltaTime;

  if (renderElapsed >= 1 / 30) {
    drawCurrentMap();
    renderElapsed = 0;
    checkLevelVictory();
  }

  animationFrameId = window.requestAnimationFrame(runMissionFrame);
}

function startMissionAnimation() {
  if (animationFrameId === null) {
    animationFrameId = window.requestAnimationFrame(runMissionFrame);
  }
}

function pauseMissionAnimation() {
  if (animationFrameId !== null) {
    window.cancelAnimationFrame(animationFrameId);
  }
  animationFrameId = null;
  previousFrameTime = 0;
  renderElapsed = 0;
}

function setupHelpDialog() {
  const dialog = document.querySelector("#help-dialog");
  const trigger = document.querySelector("#help-trigger");
  const closeButtons = [
    document.querySelector("#help-close"),
    document.querySelector("#help-done"),
  ];

  trigger.addEventListener("click", () => {
    if (dialog.open) {
      return;
    }
    dialog.showModal();
    if (window.firebreakGame.state === GAME_STATES.PLAYING) {
      pauseMissionAnimation();
    }
  });

  closeButtons.forEach((button) => {
    button.addEventListener("click", () => dialog.close());
  });

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    dialog.close();
  });

  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  });

  dialog.addEventListener("close", () => {
    if (window.firebreakGame.state === GAME_STATES.PLAYING) {
      startMissionAnimation();
    }
  });
}

function setupPauseControl() {
  const button = document.querySelector("#pause-command");
  const helpDialog = document.querySelector("#help-dialog");

  button.addEventListener("click", () => window.firebreakGame.togglePause());
  window.addEventListener("keydown", (event) => {
    if (
      event.code !== "Space" ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      helpDialog.open
    ) {
      return;
    }

    const target = event.target instanceof Element ? event.target : null;
    if (target && target.closest("button, input, textarea, select, [contenteditable='true']")) {
      return;
    }
    if (![GAME_STATES.PLAYING, GAME_STATES.PAUSED].includes(window.firebreakGame.state)) {
      return;
    }

    event.preventDefault();
    window.firebreakGame.togglePause();
  });

  renderPauseControl();
}

function renderPauseControl() {
  const button = document.querySelector("#pause-command");
  const label = document.querySelector("#pause-command-label");
  const paused = window.firebreakGame.state === GAME_STATES.PAUSED;
  const available = [GAME_STATES.PLAYING, GAME_STATES.PAUSED].includes(window.firebreakGame.state);
  const actionLabel = paused ? "Resume mission" : "Pause mission";

  button.disabled = !available;
  button.setAttribute("aria-pressed", String(paused));
  button.setAttribute("aria-label", `${actionLabel} (Space)`);
  label.textContent = actionLabel;
}

function setupMapDisplayControls() {
  const board = document.querySelector("#game-board");
  const scene = document.querySelector("#map-scene");
  const modeButtons = Array.from(document.querySelectorAll("[data-map-mode]"));
  const zoomButtons = Array.from(document.querySelectorAll("[data-map-zoom]"));
  const zoomLabel = document.querySelector("#map-zoom-level");

  function render() {
    board.dataset.mapMode = mapDisplayMode;
    scene.style.setProperty("--map-zoom", String(mapZoomPercent / 100));
    modeButtons.forEach((button) => {
      const selected = button.dataset.mapMode === mapDisplayMode;
      button.classList.toggle("map-tool--selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    zoomLabel.value = `${mapZoomPercent}%`;
    zoomButtons.forEach((button) => {
      button.disabled = (button.dataset.mapZoom === "-10" && mapZoomPercent <= 70) ||
        (button.dataset.mapZoom === "10" && mapZoomPercent >= 130);
    });
  }

  modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      mapDisplayMode = button.dataset.mapMode;
      render();
      drawCurrentMap();
    });
  });

  zoomButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const zoomChange = Number(button.dataset.mapZoom);
      mapZoomPercent = Math.max(70, Math.min(130, mapZoomPercent + zoomChange));
      render();
      resizeCanvas();
    });
  });

  render();
}

window.addEventListener("firebreak:statechange", (event) => {
  renderPauseControl();
  if (event.detail.currentState === GAME_STATES.PLAYING) {
    renderHud();
    renderTutorial();
    startMissionAnimation();
  } else if (event.detail.currentState === GAME_STATES.PAUSED) {
    pauseMissionAnimation();
    renderTutorial();
  } else if (event.detail.currentState === GAME_STATES.START) {
    missionScore = 0;
    tutorialStep = currentLevel === 1 ? "firebreak" : "level2Firebreak";
    loadLevel(currentLevel);
  } else {
    renderTutorial();
  }
});
setupHelpDialog();
setupMapDisplayControls();
setupPauseControl();
