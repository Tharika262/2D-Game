const canvas = document.querySelector("#game-canvas");
const context = canvas.getContext("2d");

const GAME_STATES = Object.freeze({
  START: "START",
  PLAYING: "PLAYING",
  LEVEL_COMPLETE: "LEVEL-COMPLETE",
  GAME_OVER: "GAME-OVER",
});

const ALLOWED_TRANSITIONS = Object.freeze({
  [GAME_STATES.START]: [GAME_STATES.PLAYING],
  [GAME_STATES.PLAYING]: [GAME_STATES.LEVEL_COMPLETE, GAME_STATES.GAME_OVER],
  [GAME_STATES.LEVEL_COMPLETE]: [GAME_STATES.START],
  [GAME_STATES.GAME_OVER]: [GAME_STATES.START],
});

const STATE_PRESENTATION = Object.freeze({
  [GAME_STATES.START]: {
    status: "MISSION STAGED",
    eyebrow: "MISSION BRIEFING",
    title: "Ready to deploy?",
    description: "Review the field briefing and response teams, then begin your operation.",
    action: "Begin mission",
    hint: "Your command map is ready.",
  },
  [GAME_STATES.PLAYING]: {
    status: "LIVE MAP",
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
    action: "Try again",
    hint: "A new deployment will begin from the briefing.",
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
      } else if (this.state === GAME_STATES.LEVEL_COMPLETE || this.state === GAME_STATES.GAME_OVER) {
        this.reset();
      }
    });

    this.renderState();
  }

  start() {
    this.transitionTo(GAME_STATES.PLAYING);
  }

  completeLevel() {
    this.transitionTo(GAME_STATES.LEVEL_COMPLETE);
  }

  gameOver() {
    this.transitionTo(GAME_STATES.GAME_OVER);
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
    const presentation = STATE_PRESENTATION[this.state];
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

function createRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;

  canvas.width = Math.round(bounds.width * pixelRatio);
  canvas.height = Math.round(bounds.height * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  drawForest(bounds.width, bounds.height);
}

function drawForest(width, height) {
  const random = createRandom(1847);
  const scale = Math.min(width, height);

  context.clearRect(0, 0, width, height);

  const ground = context.createLinearGradient(0, 0, width, height);
  ground.addColorStop(0, "#527b49");
  ground.addColorStop(0.5, "#416b42");
  ground.addColorStop(1, "#31583b");
  context.fillStyle = ground;
  context.fillRect(0, 0, width, height);

  drawGrass(width, height, scale, random);
  drawForestCover(width, height, scale, random);
  drawForestPaths(width, height, scale);
  drawGroundDetails(width, height, scale, random);
}

function drawGrass(width, height, scale, random) {
  const patches = ["#6f914c", "#73934f", "#315b3b", "#789750"];

  for (let index = 0; index < 90; index += 1) {
    const x = random() * width;
    const y = random() * height;
    const radius = scale * (0.025 + random() * 0.09);

    context.globalAlpha = 0.08 + random() * 0.1;
    context.fillStyle = patches[Math.floor(random() * patches.length)];
    context.beginPath();
    context.ellipse(x, y, radius * 1.4, radius * 0.65, random() * Math.PI, 0, Math.PI * 2);
    context.fill();
  }

  context.globalAlpha = 0.34;
  for (let index = 0; index < 750; index += 1) {
    const x = random() * width;
    const y = random() * height;
    const length = scale * (0.003 + random() * 0.009);

    context.strokeStyle = random() > 0.5 ? "#a2b96a" : "#244d34";
    context.lineWidth = Math.max(0.7, scale * 0.002);
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + length * (random() - 0.5), y - length);
    context.stroke();
  }
  context.globalAlpha = 1;
}

function drawForestCover(width, height, scale, random) {
  const trees = [];
  for (let index = 0; index < 92; index += 1) {
    trees.push({
      x: width * (0.025 + random() * 0.95),
      y: height * (0.035 + random() * 0.93),
      size: scale * (0.019 + random() * 0.024),
      shade: Math.floor(random() * 4),
    });
  }
  trees.sort((first, second) => first.y - second.y);

  trees.forEach((tree) => drawPine(tree.x, tree.y, tree.size, tree.shade));

  for (let index = 0; index < 34; index += 1) {
    drawBush(
      width * (0.02 + random() * 0.96),
      height * (0.04 + random() * 0.92),
      scale * (0.012 + random() * 0.014),
      random(),
    );
  }

  for (let index = 0; index < 16; index += 1) {
    drawRock(
      width * (0.035 + random() * 0.93),
      height * (0.045 + random() * 0.9),
      scale * (0.008 + random() * 0.012),
      random(),
    );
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

function drawForestPaths(width, height, scale) {
  context.lineCap = "round";
  context.lineJoin = "round";

  const trails = [
    {
      width: scale * 0.09,
      points: [
        [-0.04, 0.86],
        [0.2, 0.68],
        [0.31, 0.99],
        [0.49, 0.77],
        [0.69, 0.57],
        [0.61, 0.39],
        [0.84, 0.34],
        [1.04, 0.13],
      ],
    },
    {
      width: scale * 0.052,
      points: [
        [0.3, 0.81],
        [0.25, 0.58],
        [0.41, 0.49],
        [0.45, 0.3],
        [0.56, 0.17],
      ],
    },
    {
      width: scale * 0.045,
      points: [
        [0.66, 0.54],
        [0.76, 0.7],
        [0.91, 0.66],
        [1.03, 0.76],
      ],
    },
  ];

  trails.forEach((trail) => {
    traceTrail(trail.points, width, height);
    context.strokeStyle = "#554c35";
    context.lineWidth = trail.width * 1.16;
    context.stroke();

    traceTrail(trail.points, width, height);
    context.strokeStyle = "#a08b5b";
    context.lineWidth = trail.width;
    context.stroke();

    traceTrail(trail.points, width, height);
    context.strokeStyle = "rgb(207 185 125 / 32%)";
    context.lineWidth = Math.max(1, trail.width * 0.12);
    context.stroke();
  });
}

function traceTrail(points, width, height) {
  const coordinates = points.map(([x, y]) => [x * width, y * height]);
  context.beginPath();
  context.moveTo(coordinates[0][0], coordinates[0][1]);

  for (let index = 1; index < coordinates.length - 1; index += 1) {
    const current = coordinates[index];
    const next = coordinates[index + 1];
    const midpointX = (current[0] + next[0]) / 2;
    const midpointY = (current[1] + next[1]) / 2;
    context.quadraticCurveTo(current[0], current[1], midpointX, midpointY);
  }

  const last = coordinates[coordinates.length - 1];
  context.lineTo(last[0], last[1]);
}

function drawGroundDetails(width, height, scale, random) {
  for (let index = 0; index < 24; index += 1) {
    const x = random() * width;
    const y = random() * height;
    const radius = scale * (0.002 + random() * 0.003);

    context.fillStyle = random() > 0.5 ? "#bdad79" : "#d0bd83";
    context.globalAlpha = 0.55;
    context.beginPath();
    context.ellipse(x, y, radius * 1.7, radius, random() * Math.PI, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();

window.firebreakGame = new GameStateManager();
