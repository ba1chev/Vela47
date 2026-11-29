// The synthwave backdrop: a night sky with stars and drifting cloud bands, a striped
// sunset sun, wireframe mountains on both sides, an art deco skyline with lit windows,
// neon signs and blinking aviation lights, a road over a neon grid rolling towards the
// viewer, and palms, small on the horizon and large in the foreground.
//
// Everything that never moves is painted once per size into three offscreen layers,
// the sky, the land and the foreground; each frame copies them and draws only the
// stars, the clouds, the lights, the grid and the road between them. Frames are capped
// at 30 a second and drawn at one pixel per CSS pixel, and nothing is drawn while the
// tab is hidden. With reduced motion the scene is drawn once and stays still.

const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const SCENE = {
  horizon: 0.64,
  frameMs: 1000 / 30,
  gridSpeed: 0.16,
  gridRows: 18,
  gridColumns: 30,
  stars: 170,
  clouds: 6,
  sky: ["#04010d", "#140533", "#3a0a5c", "#7a1468", "#c92f6f"],
  ground: ["#14042c", "#060112"],
  sun: ["#fff27a", "#ffb43d", "#ff6a4d", "#ff3f8e", "#c41d78"],
  pink: "255, 63, 164",
  cyan: "34, 228, 240",
  silhouette: "#08010f",
  building: ["#1d0a3a", "#0b0219"],
  windows: ["255, 210, 63", "255, 63, 164", "34, 228, 240", "255, 233, 251"],
};

const sceneEl = document.getElementById("scene");
const sceneContext = sceneEl ? sceneEl.getContext("2d") : null;

function makeLayer() {
  const canvas = document.createElement("canvas");
  return { canvas, context: canvas.getContext("2d") };
}

const skyLayer = makeLayer();
const landLayer = makeLayer();
const foregroundLayer = makeLayer();

let sceneWidth = 0;
let sceneHeight = 0;
let horizonY = 0;
let sunCircle = { x: 0, y: 0, radius: 0 };
let stars = [];
let clouds = [];
let beacons = [];
let columnGradient = null;
let shootingStar = null;
let nextShootingStar = 0;
let lastFrame = 0;
let gridOffset = 0;

// A seeded generator keeps the skyline, the mountains and the stars where they were
// after a resize.
function seeded(seed) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function verticalGradient(context, top, bottom, colors) {
  const gradient = context.createLinearGradient(0, top, 0, bottom);
  colors.forEach((color, index) => gradient.addColorStop(index / (colors.length - 1), color));
  return gradient;
}

function glowLine(context, points, color, width) {
  context.lineJoin = "round";
  for (const [lineWidth, alpha] of [[width * 5, 0.12], [width * 2.2, 0.3], [width, 1]]) {
    context.strokeStyle = `rgba(${color}, ${alpha})`;
    context.lineWidth = lineWidth;
    context.beginPath();
    points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.stroke();
  }
}

// ---------- the sky ----------

function paintSky(context) {
  context.fillStyle = verticalGradient(context, 0, horizonY, SCENE.sky);
  context.fillRect(0, 0, sceneWidth, horizonY);

  for (const [x, y, radius, color] of [
    [0.18, 0.18, 0.4, "rgba(163, 77, 255, .16)"],
    [0.82, 0.12, 0.35, "rgba(34, 228, 240, .08)"],
    [0.6, 0.3, 0.5, "rgba(255, 63, 164, .1)"],
  ]) {
    const nebula = context.createRadialGradient(x * sceneWidth, y * sceneHeight, 0, x * sceneWidth, y * sceneHeight, radius * sceneWidth);
    nebula.addColorStop(0, color);
    nebula.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = nebula;
    context.fillRect(0, 0, sceneWidth, horizonY);
  }
}

// The sun is cut by horizontal gaps that widen towards the horizon, the classic
// synthwave sunset, painted on its own canvas so the gaps show the sky behind.
function paintSun(context) {
  const radius = Math.min(sceneWidth * 0.17, sceneHeight * 0.27);
  const x = sceneWidth / 2;
  const y = horizonY - radius * 0.42;
  sunCircle = { x, y, radius };

  const halo = context.createRadialGradient(x, y, radius * 0.7, x, y, radius * 3);
  halo.addColorStop(0, "rgba(255, 106, 77, .5)");
  halo.addColorStop(0.4, "rgba(255, 63, 142, .18)");
  halo.addColorStop(1, "rgba(255, 63, 142, 0)");
  context.fillStyle = halo;
  context.fillRect(0, 0, sceneWidth, horizonY);

  const sun = document.createElement("canvas");
  sun.width = sun.height = Math.ceil(radius * 2);
  const sunContext = sun.getContext("2d");
  sunContext.fillStyle = verticalGradient(sunContext, 0, radius * 2, SCENE.sun);
  sunContext.beginPath();
  sunContext.arc(radius, radius, radius, 0, Math.PI * 2);
  sunContext.fill();
  sunContext.globalCompositeOperation = "destination-out";
  for (let index = 0; index < 9; index += 1) {
    const top = radius * (0.92 + index * 0.12);
    sunContext.fillRect(0, top, radius * 2, 1.5 + index * 1.4);
  }
  context.drawImage(sun, x - radius, y - radius);
}

function placeStars() {
  const random = seeded(1984);
  stars = [];
  while (stars.length < SCENE.stars) {
    const star = {
      x: random() * sceneWidth,
      y: Math.pow(random(), 1.6) * horizonY * 0.72,
      size: random() < 0.86 ? 1 : random() < 0.7 ? 1.5 : 2.2,
      phase: random() * Math.PI * 2,
      speed: 0.5 + random() * 1.8,
      tint: random() < 0.15 ? "255, 160, 220" : random() < 0.1 ? "160, 240, 255" : "255, 240, 252",
    };
    if (Math.hypot(star.x - sunCircle.x, star.y - sunCircle.y) > sunCircle.radius * 1.25) stars.push(star);
  }
}

// Long thin bands of cloud, lit pink from below, that drift slowly across the sun.
function placeClouds() {
  const random = seeded(808);
  clouds = Array.from({ length: SCENE.clouds }, (_, index) => {
    const width = sceneWidth * (0.25 + random() * 0.3);
    const height = 6 + random() * 10;
    const sprite = document.createElement("canvas");
    sprite.width = Math.ceil(width);
    sprite.height = Math.ceil(height * 3);
    const context = sprite.getContext("2d");
    for (let puff = 0; puff < 7; puff += 1) {
      const puffX = width * (0.1 + random() * 0.8);
      const puffWidth = width * (0.15 + random() * 0.3);
      const gradient = context.createRadialGradient(puffX, height * 1.5, 0, puffX, height * 1.5, puffWidth);
      gradient.addColorStop(0, `rgba(${index % 2 ? "255, 120, 190" : "190, 90, 220"}, .32)`);
      gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
      context.fillStyle = gradient;
      context.save();
      context.translate(0, height * 1.5);
      context.scale(1, height / puffWidth);
      context.translate(0, -height * 1.5);
      context.fillRect(0, 0, width, height * 3 * (puffWidth / height));
      context.restore();
    }
    return {
      sprite,
      x: random() * sceneWidth,
      y: horizonY * (0.3 + random() * 0.45),
      speed: 4 + random() * 9,
    };
  });
}

function drawClouds(time) {
  for (const cloud of clouds) {
    const span = sceneWidth + cloud.sprite.width;
    const x = ((cloud.x - (REDUCED_MOTION ? 0 : time / 1000 * cloud.speed)) % span + span) % span - cloud.sprite.width;
    sceneContext.drawImage(cloud.sprite, x, cloud.y);
  }
}

function drawStars(time) {
  for (const star of stars) {
    const twinkle = REDUCED_MOTION ? 0.75 : 0.35 + 0.65 * Math.abs(Math.sin(time / 1000 * star.speed + star.phase));
    sceneContext.fillStyle = `rgba(${star.tint}, ${twinkle})`;
    sceneContext.fillRect(star.x, star.y, star.size, star.size);
  }
}

function drawShootingStar(time) {
  if (REDUCED_MOTION) return;
  if (!shootingStar && time > nextShootingStar) {
    shootingStar = {
      x: sceneWidth * (0.1 + Math.random() * 0.6),
      y: sceneHeight * (0.04 + Math.random() * 0.18),
      started: time,
    };
  }
  if (!shootingStar) return;

  const progress = (time - shootingStar.started) / 900;
  if (progress >= 1) {
    shootingStar = null;
    nextShootingStar = time + 6000 + Math.random() * 9000;
    return;
  }
  const headX = shootingStar.x + progress * 300;
  const headY = shootingStar.y + progress * 100;
  const tail = sceneContext.createLinearGradient(headX - 140, headY - 46, headX, headY);
  tail.addColorStop(0, "rgba(255, 233, 251, 0)");
  tail.addColorStop(1, `rgba(255, 233, 251, ${0.95 * (1 - progress)})`);
  sceneContext.strokeStyle = tail;
  sceneContext.lineWidth = 1.6;
  sceneContext.beginPath();
  sceneContext.moveTo(headX - 140, headY - 46);
  sceneContext.lineTo(headX, headY);
  sceneContext.stroke();
}

// ---------- the land ----------

// A ridge of mountains between two x positions, tallest at the outer edge, drawn as a
// dark mass with a neon ridge line and wireframe contours inside it.
function paintMountains(context, random, fromX, toX, outerHeight, color, fill) {
  const outerLeft = fromX < toX ? fromX === 0 : toX === sceneWidth;
  const step = sceneWidth / 70;
  const ridge = [];
  for (let x = Math.min(fromX, toX); x <= Math.max(fromX, toX) + 0.1; x += step) {
    const along = (x - Math.min(fromX, toX)) / Math.abs(toX - fromX);
    const outer = outerLeft ? 1 - along : along;
    const height = outerHeight * Math.pow(outer, 0.9) * (0.55 + 0.45 * random()) + outerHeight * 0.08 * Math.sin(x / 37);
    ridge.push([x, horizonY - Math.max(0, height)]);
  }
  ridge[0][1] = ridge[ridge.length - 1][1] = horizonY;
  if (outerLeft) ridge[0][1] = horizonY - outerHeight * 0.85;
  else ridge[ridge.length - 1][1] = horizonY - outerHeight * 0.85;

  context.save();
  context.beginPath();
  context.moveTo(ridge[0][0], horizonY);
  ridge.forEach(([x, y]) => context.lineTo(x, y));
  context.lineTo(ridge[ridge.length - 1][0], horizonY);
  context.closePath();
  context.fillStyle = verticalGradient(context, horizonY - outerHeight, horizonY, fill);
  context.fill();
  context.clip();

  context.lineWidth = 1;
  context.strokeStyle = `rgba(${color}, .22)`;
  for (let level = 1; level < 5; level += 1) {
    context.beginPath();
    ridge.forEach(([x, y], index) => {
      const contourY = y + (horizonY - y) * (level / 5);
      if (index) context.lineTo(x, contourY);
      else context.moveTo(x, contourY);
    });
    context.stroke();
  }
  context.beginPath();
  ridge.forEach(([x, y], index) => {
    if (index % 2) return;
    context.moveTo(x, y);
    context.lineTo(x + (x - sceneWidth / 2) * 0.08, horizonY);
  });
  context.stroke();
  context.restore();

  glowLine(context, ridge.slice(1, -1), color, 1.2);
}

// One art deco building: a body, sometimes stepped or crowned, a grid of windows of
// which a few are lit, sometimes a neon sign down its side and an antenna whose light
// blinks.
function paintBuilding(context, random, x, width, height) {
  const top = horizonY - height;
  context.fillStyle = verticalGradient(context, top, horizonY, SCENE.building);
  context.fillRect(x, top, width, height);

  const crown = random();
  if (crown < 0.3 && width > 26) {
    context.fillRect(x + width * 0.15, top - height * 0.08, width * 0.7, height * 0.08 + 1);
    context.fillRect(x + width * 0.3, top - height * 0.14, width * 0.4, height * 0.06 + 1);
  } else if (crown < 0.45 && width > 22) {
    context.beginPath();
    context.arc(x + width / 2, top + 1, width / 2, Math.PI, 0);
    context.fill();
  }

  const antenna = width > 20 && random() < 0.45;
  if (antenna) {
    const antennaX = x + width / 2;
    const antennaTop = top - height * (crown < 0.3 ? 0.14 : 0) - 14 - random() * 18;
    context.strokeStyle = SCENE.building[0];
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(antennaX, top);
    context.lineTo(antennaX, antennaTop);
    context.stroke();
    beacons.push({ x: antennaX, y: antennaTop, phase: random() * 2000 });
  }

  for (let row = top + 6; row < horizonY - 5; row += 7) {
    for (let column = x + 4; column < x + width - 4; column += 6) {
      const lit = random();
      if (lit > 0.16) continue;
      const color = SCENE.windows[Math.floor(random() * SCENE.windows.length)];
      context.fillStyle = `rgba(${color}, ${0.35 + random() * 0.5})`;
      context.fillRect(column, row, 2, 3);
    }
  }

  context.fillStyle = "rgba(255, 210, 255, .07)";
  context.fillRect(x, top, 1, height);

  if (width > 30 && random() < 0.35) {
    const color = random() < 0.5 ? SCENE.pink : SCENE.cyan;
    const signX = x + width - 5;
    glowLine(context, [[signX, top + height * 0.15], [signX, top + height * 0.55]], color, 1.5);
  }
}

function paintSkyline(context) {
  const random = seeded(47);
  beacons = [];
  const from = sceneWidth * 0.16;
  const to = sceneWidth * 0.84;
  let x = from;
  while (x < to) {
    const width = 16 + random() * 38;
    const along = (x - from) / (to - from);
    const edge = Math.min(along, 1 - along);
    const tall = edge < 0.18 ? 1 : 0.55;
    const height = sceneHeight * (0.03 + random() * 0.09 * tall) + (random() < 0.12 ? sceneHeight * 0.06 : 0);
    paintBuilding(context, random, x, width, height);
    x += width + (random() < 0.2 ? 4 : 0);
  }
}

// A palm: a tapering trunk along a curve, ringed, and a crown of drooping fronds with
// leaflets. A rim of pink light along one side makes the large ones glow against the
// sky.
function palmShape(context, baseX, baseY, height, lean, color) {
  const topX = baseX + lean * height * 0.32;
  const topY = baseY - height;
  const controlX = baseX + lean * height * 0.02;
  const controlY = baseY - height * 0.6;
  const point = (t) => [
    (1 - t) * (1 - t) * baseX + 2 * (1 - t) * t * controlX + t * t * topX,
    (1 - t) * (1 - t) * baseY + 2 * (1 - t) * t * controlY + t * t * topY,
  ];

  context.fillStyle = color;
  context.strokeStyle = color;
  const segments = 26;
  for (let index = 0; index < segments; index += 1) {
    const [x1, y1] = point(index / segments);
    const [x2, y2] = point((index + 1) / segments);
    const width = height * (0.05 - 0.025 * (index / segments));
    context.lineWidth = width;
    context.lineCap = "butt";
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2 - 0.5);
    context.stroke();
  }

  const fronds = 13;
  const random = seeded(Math.round(baseX * 7 + height));
  for (let index = 0; index < fronds; index += 1) {
    const angle = -Math.PI - 0.15 + ((Math.PI + 0.3) * index) / (fronds - 1);
    const length = height * (0.38 + 0.14 * random());
    const sideways = Math.cos(angle);
    const droop = length * (0.12 + 0.48 * Math.abs(sideways));
    const endX = topX + sideways * length;
    const endY = topY + Math.sin(angle) * length * 0.45 + droop;
    const midX = topX + sideways * length * 0.6;
    const midY = topY + Math.sin(angle) * length * 0.55 - length * 0.22;
    const spine = (t) => [
      (1 - t) * (1 - t) * topX + 2 * (1 - t) * t * midX + t * t * endX,
      (1 - t) * (1 - t) * topY + 2 * (1 - t) * t * midY + t * t * endY,
    ];

    context.lineCap = "round";
    context.lineWidth = Math.max(0.8, height * 0.0045);
    const steps = 40;
    for (let step = 3; step < steps; step += 1) {
      const t = step / steps;
      const [x, y] = spine(t);
      const [nextX, nextY] = spine(Math.min(1, t + 0.03));
      const direction = Math.atan2(nextY - y, nextX - x);
      const leaflet = length * 0.3 * Math.sin(Math.PI * (0.12 + 0.88 * t)) * (1 - 0.35 * t) * (0.8 + 0.4 * random());
      for (const side of [-1, 1]) {
        const leafAngle = direction + side * 0.85;
        const tipX = x + Math.cos(leafAngle) * leaflet * 0.8;
        const tipY = y + Math.sin(leafAngle) * leaflet * 0.8 + leaflet * 0.55;
        context.beginPath();
        context.moveTo(x, y);
        context.quadraticCurveTo(
          x + Math.cos(leafAngle) * leaflet * 0.55,
          y + Math.sin(leafAngle) * leaflet * 0.55,
          tipX,
          tipY,
        );
        context.stroke();
      }
    }

    context.lineWidth = Math.max(1.2, height * 0.011);
    context.beginPath();
    for (let step = 0; step <= 24; step += 1) {
      const [x, y] = spine(step / 24);
      if (step) context.lineTo(x, y);
      else context.moveTo(x, y);
    }
    context.stroke();
  }

  for (const [dx, dy] of [[-0.012, 0.02], [0.012, 0.025], [0, 0.035]]) {
    context.beginPath();
    context.arc(topX + dx * height, topY + dy * height, height * 0.016, 0, Math.PI * 2);
    context.fill();
  }
}

function paintPalm(context, baseX, baseY, height, lean, rim) {
  if (rim) {
    context.save();
    context.translate(-2, 0);
    palmShape(context, baseX, baseY, height, lean, `rgba(${SCENE.pink}, .55)`);
    context.restore();
  }
  palmShape(context, baseX, baseY, height, lean, SCENE.silhouette);
}

function paintGround(context) {
  context.fillStyle = verticalGradient(context, horizonY, sceneHeight, SCENE.ground);
  context.fillRect(0, horizonY, sceneWidth, sceneHeight - horizonY);

  context.save();
  context.translate(sunCircle.x, horizonY);
  context.scale(1.6, 1);
  const reflection = context.createRadialGradient(0, 0, 0, 0, 0, sceneHeight - horizonY);
  reflection.addColorStop(0, "rgba(255, 106, 77, .4)");
  reflection.addColorStop(0.45, "rgba(255, 63, 142, .1)");
  reflection.addColorStop(1, "rgba(255, 63, 142, 0)");
  context.fillStyle = reflection;
  context.fillRect(-sceneWidth, 0, sceneWidth * 2, sceneHeight - horizonY);
  context.restore();

  const glow = context.createLinearGradient(0, horizonY - 24, 0, horizonY + 30);
  glow.addColorStop(0, `rgba(${SCENE.cyan}, 0)`);
  glow.addColorStop(0.45, `rgba(${SCENE.cyan}, .4)`);
  glow.addColorStop(1, `rgba(${SCENE.cyan}, 0)`);
  context.fillStyle = glow;
  context.fillRect(0, horizonY - 24, sceneWidth, 54);
}

function paintLand(context) {
  const random = seeded(2026);
  const tall = sceneHeight * 0.26;
  paintMountains(context, random, 0, sceneWidth * 0.36, tall, SCENE.cyan, ["#2a0d4f", "#0e0322"]);
  paintMountains(context, random, sceneWidth * 0.64, sceneWidth, tall * 0.95, SCENE.cyan, ["#2a0d4f", "#0e0322"]);
  paintMountains(context, random, 0, sceneWidth * 0.24, tall * 0.6, SCENE.pink, ["#3a0d55", "#12032a"]);
  paintMountains(context, random, sceneWidth * 0.76, sceneWidth, tall * 0.55, SCENE.pink, ["#3a0d55", "#12032a"]);
  paintSkyline(context);
  paintGround(context);
  const palm = Math.min(sceneHeight * 0.16, 130);
  paintPalm(context, sceneWidth * 0.2, horizonY + 2, palm, 0.4, false);
  paintPalm(context, sceneWidth * 0.235, horizonY + 2, palm * 0.75, -0.3, false);
  paintPalm(context, sceneWidth * 0.79, horizonY + 2, palm * 0.9, -0.35, false);
}

function paintForeground(context) {
  const palm = Math.min(sceneHeight * 0.78, 700);
  paintPalm(context, sceneWidth * 0.035, sceneHeight + 10, palm, 0.55, true);
  paintPalm(context, sceneWidth * 0.075, sceneHeight + 20, palm * 0.72, 0.15, true);
  paintPalm(context, sceneWidth * 0.97, sceneHeight + 10, palm * 0.92, -0.5, true);
}

// ---------- the grid and the road ----------

// Rows move from the horizon towards the viewer: a row at depth z sits at
// horizon + depth / z, so rows bunch up far away and spread out close by.
function drawGrid() {
  const depth = sceneHeight - horizonY;
  const centerX = sceneWidth / 2;

  sceneContext.lineWidth = 1;
  for (let row = 0; row < SCENE.gridRows; row += 1) {
    const z = SCENE.gridRows - row - gridOffset;
    if (z <= 0) continue;
    const y = horizonY + depth / z;
    if (y > sceneHeight) continue;
    const nearness = (y - horizonY) / depth;
    sceneContext.strokeStyle = `rgba(${SCENE.pink}, ${0.1 + nearness * 0.75})`;
    sceneContext.beginPath();
    sceneContext.moveTo(0, y);
    sceneContext.lineTo(sceneWidth, y);
    sceneContext.stroke();
  }

  const spread = sceneWidth * 3;
  sceneContext.strokeStyle = columnGradient;
  sceneContext.beginPath();
  for (let column = 0; column <= SCENE.gridColumns; column += 1) {
    const bottomX = centerX - spread / 2 + (spread / SCENE.gridColumns) * column;
    sceneContext.moveTo(centerX + (bottomX - centerX) * 0.02, horizonY);
    sceneContext.lineTo(bottomX, sceneHeight);
  }
  sceneContext.stroke();
}

function drawRoad() {
  const depth = sceneHeight - horizonY;
  const centerX = sceneWidth / 2;
  const halfBottom = sceneWidth * 0.16;

  sceneContext.fillStyle = "rgba(6, 1, 16, .55)";
  sceneContext.beginPath();
  sceneContext.moveTo(centerX - 2, horizonY);
  sceneContext.lineTo(centerX + 2, horizonY);
  sceneContext.lineTo(centerX + halfBottom, sceneHeight);
  sceneContext.lineTo(centerX - halfBottom, sceneHeight);
  sceneContext.fill();

  for (const side of [-1, 1]) {
    sceneContext.strokeStyle = `rgba(${SCENE.cyan}, .25)`;
    sceneContext.lineWidth = 5;
    sceneContext.beginPath();
    sceneContext.moveTo(centerX + side * 2, horizonY);
    sceneContext.lineTo(centerX + side * halfBottom, sceneHeight);
    sceneContext.stroke();
    sceneContext.strokeStyle = `rgba(${SCENE.cyan}, .9)`;
    sceneContext.lineWidth = 1.5;
    sceneContext.stroke();
  }

  sceneContext.fillStyle = "rgba(255, 233, 160, .85)";
  for (let dash = 0; dash < SCENE.gridRows; dash += 1) {
    const zNear = dash + 1 - gridOffset;
    const zFar = zNear + 0.45;
    if (zNear <= 0.15) continue;
    const yNear = Math.min(sceneHeight, horizonY + depth / zNear);
    const yFar = horizonY + depth / zFar;
    const halfNear = (yNear - horizonY) / depth * 4;
    const halfFar = (yFar - horizonY) / depth * 4;
    sceneContext.beginPath();
    sceneContext.moveTo(centerX - halfFar, yFar);
    sceneContext.lineTo(centerX + halfFar, yFar);
    sceneContext.lineTo(centerX + halfNear, yNear);
    sceneContext.lineTo(centerX - halfNear, yNear);
    sceneContext.fill();
  }
}

function drawBeacons(time) {
  for (const beacon of beacons) {
    const on = REDUCED_MOTION || (time + beacon.phase) % 2000 < 900;
    if (!on) continue;
    const glow = sceneContext.createRadialGradient(beacon.x, beacon.y, 0, beacon.x, beacon.y, 7);
    glow.addColorStop(0, "rgba(255, 70, 90, .95)");
    glow.addColorStop(1, "rgba(255, 70, 90, 0)");
    sceneContext.fillStyle = glow;
    sceneContext.fillRect(beacon.x - 7, beacon.y - 7, 14, 14);
  }
}

// ---------- frames ----------

function paintLayers() {
  for (const layer of [skyLayer, landLayer, foregroundLayer]) {
    layer.canvas.width = sceneWidth;
    layer.canvas.height = sceneHeight;
  }
  horizonY = Math.round(sceneHeight * SCENE.horizon);
  paintSky(skyLayer.context);
  paintSun(skyLayer.context);
  paintLand(landLayer.context);
  paintForeground(foregroundLayer.context);

  columnGradient = sceneContext.createLinearGradient(0, horizonY, 0, sceneHeight);
  columnGradient.addColorStop(0, `rgba(${SCENE.pink}, .06)`);
  columnGradient.addColorStop(1, `rgba(${SCENE.pink}, .7)`);
}

function drawScene(time) {
  sceneContext.drawImage(skyLayer.canvas, 0, 0);
  drawStars(time);
  drawShootingStar(time);
  drawClouds(time);
  sceneContext.drawImage(landLayer.canvas, 0, 0);
  drawBeacons(time);
  drawGrid();
  drawRoad();
  sceneContext.drawImage(foregroundLayer.canvas, 0, 0);
}

function resizeScene() {
  sceneWidth = sceneEl.width = window.innerWidth;
  sceneHeight = sceneEl.height = window.innerHeight;
  paintLayers();
  placeStars();
  placeClouds();
  drawScene(performance.now());
}

function animateScene(time) {
  requestAnimationFrame(animateScene);
  if (document.hidden || time - lastFrame < SCENE.frameMs) return;
  const elapsed = lastFrame ? Math.min(time - lastFrame, 100) : 0;
  lastFrame = time;
  gridOffset = (gridOffset + SCENE.gridSpeed * elapsed / 100) % 1;
  drawScene(time);
}

if (sceneContext) {
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resizeScene, 120);
  });
  resizeScene();
  nextShootingStar = performance.now() + 3000;
  if (!REDUCED_MOTION) requestAnimationFrame(animateScene);
}
