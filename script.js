const canvas = document.querySelector("#game-canvas");
const context = canvas.getContext("2d");

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;

  canvas.width = Math.round(bounds.width * pixelRatio);
  canvas.height = Math.round(bounds.height * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  drawBoard(bounds.width, bounds.height);
}

function drawBoard(width, height) {
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#263b2e";
  context.fillRect(0, 0, width, height);

  context.fillStyle = "#d7e0cf";
  context.font = "600 16px Segoe UI, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("Your command map will appear here", width / 2, height / 2);
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
