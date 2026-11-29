// The backdrop: a cartoon Miami dusk. A night sky with stars and drifting cloud bands
// over a striped sun setting into the sea, its reflection glinting on the water, a
// yacht, two jet skis and a sailboat crossing it, a beach with foam and striped
// umbrellas, two rows of pastel art deco hotels with lit
// windows, neon signs and blinking aviation lights, and a road with sidewalks through a
// lawn down to the beach, lined with street lamps and palms that pass by as if the
// viewer were driving towards the sea. Large palms frame the foreground. That is the
// drive, shown at the sign-in gate. Signing in plays the arrival: the car speeds up,
// the view rushes to the end of the road and the city fades in. The city is Ocean
// Drive at street level, hotels with awnings, shop windows and neon blade signs on
// both sides, palms and lamps on the sidewalks, and the beach, the sea and the sun at
// the end of the street. It stands still: only the stars, the clouds, the water and
// the neon move.
//
// The look is flat colour with soft gradients, two tones per surface and dark outlines,
// all drawn with the canvas API: no image is loaded. Everything that never moves is
// painted once per size into three offscreen layers, the sky, the land and the
// foreground, and the palms and the lamp glow into sprites; each frame copies them and
// draws only the stars, the clouds, the glints and the boats on the water, the
// beacons, the lane marks and the roadside between them. The sea is part of the sky
// layer and the hotels of the land layer, so the boats pass behind the hotels. Frames are capped at 30 a second and drawn at one pixel per CSS pixel,
// and nothing is drawn while the tab is hidden. With reduced motion the scene is drawn
// once and stays still.

const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const SCENE = {
  horizon: 0.55,
  frameMs: 1000 / 30,
  speed: 0.55,
  laneMarks: 40,
  markSpacing: 0.5,
  roadside: 24,
  roadsideSpacing: 0.6,
  stars: 170,
  clouds: 6,
  sky: ["#04010d", "#140533", "#3a0a5c", "#7a1468", "#c92f6f"],
  sea: ["#c4528a", "#7a3488", "#3c2c80", "#2a3a86"],
  sand: ["#ffcf9e", "#f2a98a", "#d98a84"],
  lawn: ["#3a3a76", "#2c4268", "#173f48", "#0b2228"],
  asphalt: ["#5a4378", "#2c2244", "#16101f"],
  sidewalk: ["#e0a6bf", "#a8608a", "#5c2f55"],
  outline: "rgba(22, 6, 38, .9)",
  sun: ["#fff27a", "#ffb43d", "#ff6a4d", "#ff3f8e", "#c41d78"],
  pink: "255, 63, 164",
  cyan: "34, 228, 240",
  silhouette: "#08010f",
  facades: [
    ["#9a5aae", "#5c2c78"], ["#6a5cbc", "#3a3080"], ["#c0628f", "#74305e"],
    ["#5a86b4", "#2f507c"], ["#b07ab8", "#6a4280"], ["#d8728a", "#8a3a58"],
  ],
  windows: ["#ffe08a", "#ffd0f0", "#a8f4ff"],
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
const cityLayer = makeLayer();

let sceneWidth = 0;
let sceneHeight = 0;
let horizonY = 0;
let shoreY = 0;
let sandY = 0;
let roadEndY = 0;
let glints = [];
let sunCircle = { x: 0, y: 0, radius: 0 };
let stars = [];
let clouds = [];
let beacons = [];
let palmSprites = [];
let lampGlow = null;
let vesselSprites = {};
let shootingStar = null;
let nextShootingStar = 0;
let lastFrame = 0;
let travel = 0;
let mode = "drive";
let cityPainted = false;
let neonSigns = [];
let arrival = null;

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

// A smooth line through points, each bend drawn as a curve to the midpoint of the next
// segment, so hills come out round rather than jagged.
function smoothPath(context, points) {
  context.moveTo(points[0][0], points[0][1]);
  for (let index = 1; index < points.length - 1; index += 1) {
    const [x, y] = points[index];
    const [nextX, nextY] = points[index + 1];
    context.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
  }
  const [lastX, lastY] = points[points.length - 1];
  context.lineTo(lastX, lastY);
}

// One pastel art deco building, cel-shaded: a face lit from the top, a shadowed strip
// on the side away from the sun, a warm rim on the side facing it, a dark outline, a
// crown (stepped, domed, a spire or a plain parapet), rows of windows of which some are
// lit, and sometimes a neon sign and an antenna whose light blinks.
function paintBuilding(context, random, x, width, height) {
  const top = sandY - height;
  const [lit, shade] = SCENE.facades[Math.floor(random() * SCENE.facades.length)];
  const facesSun = x + width / 2 < sunCircle.x ? 1 : -1;
  const body = (bodyX, bodyTop, bodyWidth) => {
    context.fillStyle = verticalGradient(context, bodyTop, sandY, [lit, shade]);
    context.fillRect(bodyX, bodyTop, bodyWidth, sandY - bodyTop);
    const side = Math.max(3, bodyWidth * 0.2);
    context.fillStyle = "rgba(24, 6, 44, .35)";
    context.fillRect(facesSun > 0 ? bodyX : bodyX + bodyWidth - side, bodyTop, side, sandY - bodyTop);
    context.fillStyle = "rgba(255, 186, 160, .55)";
    context.fillRect(facesSun > 0 ? bodyX + bodyWidth - 2 : bodyX, bodyTop, 2, sandY - bodyTop);
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 1.5;
    context.strokeRect(bodyX + 0.5, bodyTop + 0.5, bodyWidth - 1, sandY - bodyTop);
  };

  const crown = random();
  let roof = top;
  if (crown < 0.3 && width > 28) {
    body(x + width * 0.3, top - height * 0.16, width * 0.4);
    body(x + width * 0.15, top - height * 0.08, width * 0.7);
    roof = top - height * 0.16;
  } else if (crown < 0.45 && width > 24) {
    context.fillStyle = lit;
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(x + width / 2, top + 1, width * 0.32, Math.PI, 0);
    context.fill();
    context.stroke();
    roof = top - width * 0.32;
  } else if (crown < 0.55 && width > 20) {
    context.fillStyle = shade;
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(x + width * 0.3, top + 1);
    context.lineTo(x + width / 2, top - height * 0.22);
    context.lineTo(x + width * 0.7, top + 1);
    context.fill();
    context.stroke();
    roof = top - height * 0.22;
  }
  body(x, top, width);
  context.fillStyle = "rgba(255, 220, 235, .35)";
  context.fillRect(x + 1, top + 1, width - 2, 2);

  for (let row = top + 8; row < sandY - 8; row += 10) {
    for (let column = x + 5; column < x + width - 7; column += 8) {
      const isLit = random() < 0.3;
      context.fillStyle = isLit
        ? SCENE.windows[random() < 0.8 ? 0 : Math.floor(random() * SCENE.windows.length)]
        : "rgba(30, 12, 58, .8)";
      context.fillRect(column, row, 4, 5);
    }
  }

  if (width > 30 && random() < 0.4) {
    const color = random() < 0.5 ? SCENE.pink : SCENE.cyan;
    const signX = facesSun > 0 ? x + width - 7 : x + 7;
    glowLine(context, [[signX, top + height * 0.15], [signX, top + height * 0.6]], color, 2);
  }

  if (width > 20 && random() < 0.45) {
    const antennaTop = roof - 12 - random() * 16;
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(x + width / 2, roof);
    context.lineTo(x + width / 2, antennaTop);
    context.stroke();
    beacons.push({ x: x + width / 2, y: antennaTop, phase: random() * 2000 });
  }
}

// Two clusters of hotels along the beachfront, one on each side, tallest in their
// middle. The sea stays open between them, where the sun sets, and towards both edges
// of the screen, which is what shows beside the app, so the boats can be seen there.
function paintSkyline(context) {
  const random = seeded(47);
  beacons = [];
  for (const [from, to] of [[0.12, 0.38], [0.62, 0.88]]) {
    let x = sceneWidth * from;
    while (x < sceneWidth * to) {
      const width = 22 + random() * 40;
      const along = (x - sceneWidth * from) / (sceneWidth * (to - from));
      const middle = 1 - Math.abs(along - 0.5) * 2;
      const height = sceneHeight * (0.03 + 0.05 * middle + random() * 0.06 * (0.4 + middle))
        + (random() < 0.12 ? sceneHeight * 0.04 : 0);
      paintBuilding(context, random, x, Math.min(width, sceneWidth * to - x), height);
      x += width + (random() < 0.25 ? 3 + random() * 6 : 0);
    }
  }
}

// The sea from the horizon to the shore: the sky's colours mirrored and darkening
// towards the beach, faint wave lines, a soft glow under the sun and a line of foam.
function paintSea(context) {
  context.fillStyle = verticalGradient(context, horizonY, shoreY, SCENE.sea);
  context.fillRect(0, horizonY, sceneWidth, shoreY - horizonY + 1);

  const glow = context.createRadialGradient(sunCircle.x, horizonY, 0, sunCircle.x, horizonY, sunCircle.radius * 2.2);
  glow.addColorStop(0, "rgba(255, 170, 110, .55)");
  glow.addColorStop(1, "rgba(255, 120, 150, 0)");
  context.fillStyle = glow;
  context.fillRect(0, horizonY, sceneWidth, shoreY - horizonY);

  const random = seeded(919);
  context.lineCap = "round";
  for (let wave = 0; wave < 70; wave += 1) {
    const along = Math.pow(random(), 1.5);
    const y = horizonY + 2 + (shoreY - horizonY - 4) * along;
    const length = 8 + along * 40 + random() * 30;
    const x = random() * sceneWidth;
    context.strokeStyle = `rgba(255, 210, 235, ${0.12 + along * 0.2})`;
    context.lineWidth = 1 + along;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + length, y);
    context.stroke();
  }

  context.strokeStyle = "rgba(255, 220, 240, .5)";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(0, horizonY + 0.5);
  context.lineTo(sceneWidth, horizonY + 0.5);
  context.stroke();

  const foam = [];
  for (let x = -20; x <= sceneWidth + 20; x += 18) foam.push([x, shoreY - 1.5 + Math.sin(x / 23) * 1.5]);
  context.beginPath();
  smoothPath(context, foam);
  context.strokeStyle = "rgba(255, 255, 255, .8)";
  context.lineWidth = 2.5;
  context.stroke();
}

// The sun's reflection: short bright dashes in a column under it, wider towards the
// shore, that flicker as the water moves.
function placeGlints() {
  const random = seeded(4242);
  glints = [];
  const rows = 26;
  for (let row = 0; row < rows; row += 1) {
    const along = (row + 0.5) / rows;
    const y = horizonY + 2 + (shoreY - horizonY - 5) * along;
    const half = sunCircle.radius * (0.35 + 0.65 * along);
    for (let dash = 0; dash < 2 + Math.floor(random() * 3); dash += 1) {
      glints.push({
        x: sunCircle.x + (random() * 2 - 1) * half,
        y,
        length: 6 + random() * (10 + along * 26),
        height: 1 + along * 1.5,
        phase: random() * Math.PI * 2,
        speed: 1.5 + random() * 3,
        color: random() < 0.6 ? "255, 226, 140" : "255, 150, 110",
      });
    }
  }
}

function drawGlints(time) {
  for (const glint of glints) {
    const shimmer = REDUCED_MOTION ? 0.7 : 0.25 + 0.75 * Math.abs(Math.sin(time / 1000 * glint.speed + glint.phase));
    sceneContext.fillStyle = `rgba(${glint.color}, ${shimmer})`;
    sceneContext.fillRect(glint.x - glint.length / 2, glint.y, glint.length, glint.height);
  }
}

// The beach between the sea and the hotels: warm sand with a few grains and, in the
// open middle, small striped umbrellas.
function paintBeach(context) {
  context.fillStyle = verticalGradient(context, shoreY, sandY, SCENE.sand);
  context.fillRect(0, shoreY, sceneWidth, sandY - shoreY + 1);

  const random = seeded(515);
  context.fillStyle = "rgba(150, 70, 80, .18)";
  for (let grain = 0; grain < 400; grain += 1) {
    context.fillRect(random() * sceneWidth, shoreY + random() * (sandY - shoreY), 1, 1);
  }

  const stripes = [["#ff5fa8", "#fff1f6"], ["#22c8e0", "#fff1f6"], ["#ffb43d", "#fff1f6"]];
  for (let umbrella = 0; umbrella < 7; umbrella += 1) {
    const x = sceneWidth * (0.39 + random() * 0.22);
    if (Math.abs(x - sceneWidth / 2) < sceneWidth * 0.035) continue;
    const baseY = shoreY + (sandY - shoreY) * (0.45 + random() * 0.45);
    const size = 5 + (baseY - shoreY) * 0.35;
    const [first, second] = stripes[umbrella % stripes.length];
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, baseY);
    context.lineTo(x, baseY - size * 1.3);
    context.stroke();
    for (let slice = 0; slice < 4; slice += 1) {
      context.fillStyle = slice % 2 ? second : first;
      context.beginPath();
      context.moveTo(x, baseY - size * 1.3);
      context.arc(x, baseY - size * 1.1, size, Math.PI + (Math.PI * slice) / 4, Math.PI + (Math.PI * (slice + 1)) / 4);
      context.closePath();
      context.fill();
    }
  }
}

// Where the road and its sidewalks are at a height on the ground: the half widths grow
// with nearness, from a point where the road meets the beach to the bottom of the
// screen, so the road narrows to nothing in the distance.
function roadAt(y) {
  const nearness = Math.max(0, (y - roadEndY) / (sceneHeight - roadEndY));
  const road = 1.5 + sceneWidth * 0.17 * nearness;
  return { nearness, road, sidewalk: road + sceneWidth * 0.05 * nearness };
}

function strip(context, fromHalf, toHalf, side) {
  const centerX = sceneWidth / 2;
  const bottom = roadAt(sceneHeight);
  context.beginPath();
  context.moveTo(centerX + side * fromHalf(roadAt(sandY)), sandY);
  context.lineTo(centerX + side * toHalf(roadAt(sandY)), sandY);
  context.lineTo(centerX + side * toHalf(bottom), sceneHeight);
  context.lineTo(centerX + side * fromHalf(bottom), sceneHeight);
  context.closePath();
  context.fill();
}

function paintGround(context) {
  const centerX = sceneWidth / 2;
  const depth = sceneHeight - horizonY;
  const lawn = sceneHeight - sandY;
  context.fillStyle = verticalGradient(context, sandY, sceneHeight, SCENE.lawn);
  context.fillRect(0, sandY, sceneWidth, lawn);

  const random = seeded(77);
  context.lineCap = "round";
  for (let tuft = 0; tuft < 1100; tuft += 1) {
    const y = sandY + 3 + lawn * Math.pow(random(), 1.4);
    const { nearness, sidewalk } = roadAt(y);
    const x = random() * sceneWidth;
    if (Math.abs(x - centerX) < sidewalk + 4) continue;
    const size = 1.5 + nearness * 9;
    context.strokeStyle = random() < 0.5 ? "rgba(110, 200, 170, .22)" : "rgba(10, 30, 36, .35)";
    context.lineWidth = Math.max(1, nearness * 2.2);
    context.beginPath();
    context.moveTo(x - size * 0.5, y - size);
    context.lineTo(x, y);
    context.lineTo(x + size * 0.45, y - size * 1.1);
    context.stroke();
  }

  context.fillStyle = verticalGradient(context, horizonY, sceneHeight, SCENE.sidewalk);
  for (const side of [-1, 1]) strip(context, (at) => at.road, (at) => at.sidewalk, side);
  context.fillStyle = verticalGradient(context, horizonY, sceneHeight, SCENE.asphalt);
  strip(context, () => 0, (at) => at.road, 1);
  strip(context, () => 0, (at) => at.road, -1);

  context.fillStyle = "rgba(255, 255, 255, .05)";
  for (let speck = 0; speck < 700; speck += 1) {
    const y = sandY + lawn * Math.pow(random(), 1.3);
    const { road, nearness } = roadAt(y);
    const x = centerX + (random() * 2 - 1) * road;
    context.fillRect(x, y, 1 + nearness * 2, 1 + nearness * 2);
  }

  context.save();
  context.translate(centerX, sandY);
  context.scale(1.4, 1);
  const sheen = context.createRadialGradient(0, 0, 0, 0, 0, depth * 0.9);
  sheen.addColorStop(0, "rgba(255, 150, 110, .45)");
  sheen.addColorStop(0.5, "rgba(255, 90, 150, .12)");
  sheen.addColorStop(1, "rgba(255, 90, 150, 0)");
  context.fillStyle = sheen;
  context.fillRect(-sceneWidth, 0, sceneWidth * 2, depth);
  context.restore();

  for (const side of [-1, 1]) {
    for (const [half, color, width] of [
      [(at) => at.road, SCENE.outline, 3],
      [(at) => at.road * 0.93, "rgba(255, 246, 250, .85)", 2],
    ]) {
      const bottom = roadAt(sceneHeight);
      context.strokeStyle = color;
      context.lineWidth = width;
      context.beginPath();
      context.moveTo(centerX + side * half(roadAt(sandY)), sandY);
      context.lineTo(centerX + side * half(bottom), sceneHeight);
      context.stroke();
    }
  }

  const haze = context.createLinearGradient(0, horizonY - 24, 0, horizonY + 6);
  haze.addColorStop(0, "rgba(255, 130, 150, 0)");
  haze.addColorStop(1, "rgba(255, 150, 160, .3)");
  context.fillStyle = haze;
  context.fillRect(0, horizonY - 24, sceneWidth, 30);
}

// Round bushes along the foot of the hotels, each a dark mass with a lighter top.
function paintBushes(context) {
  const random = seeded(311);
  const centerX = sceneWidth / 2;
  for (let bush = 0; bush < 90; bush += 1) {
    const x = random() * sceneWidth;
    if (Math.abs(x - centerX) < roadAt(sandY).sidewalk + 10) continue;
    const y = sandY + 3 + random() * 6;
    const radius = 4 + random() * 7;
    context.fillStyle = "#1c3a4a";
    context.beginPath();
    context.arc(x, y, radius, Math.PI, 0);
    context.fill();
    context.fillStyle = "rgba(90, 170, 160, .35)";
    context.beginPath();
    context.arc(x - radius * 0.25, y - radius * 0.35, radius * 0.45, 0, Math.PI * 2);
    context.fill();
  }
}

function paintLand(context) {
  paintBeach(context);
  paintGround(context);
  paintSkyline(context);
  paintBushes(context);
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

function paintForeground(context) {
  const palm = Math.min(sceneHeight * 0.78, 700);
  paintPalm(context, sceneWidth * 0.035, sceneHeight + 10, palm, 0.55, true);
  paintPalm(context, sceneWidth * 0.97, sceneHeight + 10, palm * 0.92, -0.5, true);
}

// The roadside palms, one leaning each way, and the lamps' warm halo, as sprites that
// each frame scales by distance instead of drawing them again.
function paintSprites() {
  vesselSprites = {
    yacht: bothWays(200, 92, paintYacht),
    jet: bothWays(72, 44, paintJetSki),
    sail: bothWays(64, 76, paintSailboat),
  };

  palmSprites = [0.3, -0.3].map((lean) => {
    const sprite = document.createElement("canvas");
    sprite.width = 520;
    sprite.height = 560;
    paintPalm(sprite.getContext("2d"), 260, 560, 420, lean, true);
    return sprite;
  });

  lampGlow = document.createElement("canvas");
  lampGlow.width = lampGlow.height = 128;
  const context = lampGlow.getContext("2d");
  const glow = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, "rgba(255, 236, 170, .95)");
  glow.addColorStop(0.25, "rgba(255, 190, 120, .45)");
  glow.addColorStop(1, "rgba(255, 140, 120, 0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 128, 128);
}

// ---------- the boats ----------

// Each boat is painted once facing right and once mirrored, so a frame only scales
// and places a sprite.
function bothWays(width, height, paint) {
  const right = document.createElement("canvas");
  right.width = width;
  right.height = height;
  paint(right.getContext("2d"));
  const left = document.createElement("canvas");
  left.width = width;
  left.height = height;
  const context = left.getContext("2d");
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(right, 0, 0);
  return { right, left };
}

function outlined(context, fill, draw) {
  context.beginPath();
  draw();
  context.fillStyle = fill;
  context.fill();
  context.strokeStyle = SCENE.outline;
  context.lineWidth = 2;
  context.lineJoin = "round";
  context.stroke();
}

// A white two-deck yacht with a pink stripe, a navy waterline, dark tinted windows
// with a few lit, a mast and a pink pennant.
function paintYacht(context) {
  const hull = () => {
    context.moveTo(8, 56);
    context.lineTo(176, 52);
    context.lineTo(198, 50);
    context.quadraticCurveTo(186, 70, 166, 80);
    context.lineTo(26, 80);
    context.quadraticCurveTo(12, 70, 8, 56);
    context.closePath();
  };
  outlined(context, "#fff4fa", hull);
  context.save();
  context.beginPath();
  hull();
  context.clip();
  context.fillStyle = "#ff5fa8";
  context.fillRect(0, 60, 200, 5);
  context.fillStyle = "#2b2f6e";
  context.fillRect(0, 73, 200, 8);
  context.restore();

  outlined(context, "#f2e6ff", () => {
    context.moveTo(40, 54);
    context.lineTo(46, 34);
    context.lineTo(150, 34);
    context.lineTo(160, 53);
    context.closePath();
  });
  context.fillStyle = "#26386e";
  context.fillRect(54, 39, 92, 8);
  outlined(context, "#fff4fa", () => {
    context.moveTo(70, 34);
    context.lineTo(76, 20);
    context.lineTo(126, 20);
    context.lineTo(134, 34);
    context.closePath();
  });
  context.fillStyle = "#26386e";
  context.fillRect(82, 24, 42, 6);
  context.fillStyle = "#ffe08a";
  for (const x of [60, 84, 112, 132]) context.fillRect(x, 41, 6, 4);
  context.fillRect(92, 25, 5, 3);

  context.strokeStyle = SCENE.outline;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(100, 20);
  context.lineTo(100, 4);
  context.stroke();
  context.fillStyle = "#ff3fa4";
  context.beginPath();
  context.moveTo(100, 4);
  context.lineTo(114, 8);
  context.lineTo(100, 12);
  context.fill();
}

// A cyan jet ski with a pink stripe and its rider, seated and leaning into the
// handlebar, sized to the craft: a seated rider stands about a third of its length.
function paintJetSki(context) {
  outlined(context, "#22c8e0", () => {
    context.moveTo(4, 32);
    context.lineTo(56, 30);
    context.lineTo(68, 27);
    context.quadraticCurveTo(64, 38, 54, 40);
    context.lineTo(10, 40);
    context.closePath();
  });
  context.fillStyle = "#ff5fa8";
  context.fillRect(12, 33, 44, 3);
  context.fillStyle = "#2a1240";
  context.fillRect(18, 26, 22, 5);

  context.lineCap = "round";
  context.strokeStyle = SCENE.outline;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(49, 29);
  context.lineTo(51, 23);
  context.stroke();
  outlined(context, "#ff5fa8", () => {
    context.moveTo(28, 27);
    context.lineTo(31, 19);
    context.lineTo(36, 19);
    context.lineTo(35, 27);
    context.closePath();
  });
  context.strokeStyle = "#f2c09a";
  context.lineWidth = 1.8;
  context.beginPath();
  context.moveTo(35, 21);
  context.lineTo(49, 23);
  context.stroke();
  context.lineWidth = 1.5;
  outlined(context, "#f2c09a", () => context.arc(34, 15.5, 3.2, 0, Math.PI * 2));
}

// A small sailboat: a white hull, a mainsail striped pink and a jib.
function paintSailboat(context) {
  outlined(context, "#fff4fa", () => {
    context.moveTo(4, 60);
    context.lineTo(60, 60);
    context.quadraticCurveTo(54, 72, 44, 72);
    context.lineTo(14, 72);
    context.closePath();
  });
  context.strokeStyle = SCENE.outline;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(30, 60);
  context.lineTo(30, 4);
  context.stroke();
  outlined(context, "#fff4fa", () => {
    context.moveTo(28, 6);
    context.lineTo(28, 56);
    context.lineTo(4, 56);
    context.closePath();
  });
  context.fillStyle = "#ff5fa8";
  context.fillRect(12, 40, 15, 4);
  context.fillRect(18, 28, 9, 4);
  outlined(context, "#ffd6ec", () => {
    context.moveTo(33, 10);
    context.lineTo(56, 56);
    context.lineTo(33, 56);
    context.closePath();
  });
}

// Where each boat sails: how far out (0 at the horizon, 1 at the shore), its speed in
// pixels a second, which way it goes, where it starts and how it rocks. A boat crosses
// the whole width and wraps around, hidden behind the hotels on both sides.
const VESSELS = [
  { kind: "sail", along: 0.1, speed: 7, direction: 1, start: 0.3, size: 0.03, phase: 0.4 },
  { kind: "yacht", along: 0.42, speed: 16, direction: -1, start: 0.62, size: 0.075, phase: 1.3 },
  { kind: "jet", along: 0.72, speed: 95, direction: 1, start: 0.1, size: 0.028, phase: 2.1 },
  { kind: "jet", along: 0.86, speed: 120, direction: -1, start: 0.7, size: 0.03, phase: 3.6 },
];

function drawWake(x, y, width, height, direction, kind, time) {
  const stern = x - direction * width * 0.48;
  const length = kind === "jet" ? width * 2.6 : width * 1.2;
  const trail = sceneContext.createLinearGradient(stern, 0, stern - direction * length, 0);
  trail.addColorStop(0, "rgba(255, 255, 255, .85)");
  trail.addColorStop(1, "rgba(255, 255, 255, 0)");
  sceneContext.strokeStyle = trail;
  sceneContext.lineCap = "round";
  for (const [offset, widthFactor] of [[0, 0.09], [0.12, 0.05], [-0.12, 0.05]]) {
    sceneContext.lineWidth = Math.max(1, height * widthFactor);
    sceneContext.beginPath();
    sceneContext.moveTo(stern, y - height * 0.05);
    sceneContext.lineTo(stern - direction * length, y + height * offset);
    sceneContext.stroke();
  }
  if (kind === "jet") {
    sceneContext.fillStyle = "rgba(255, 255, 255, .7)";
    for (let drop = 0; drop < 5; drop += 1) {
      const lift = Math.abs(Math.sin(time / 120 + drop * 1.7));
      sceneContext.beginPath();
      sceneContext.arc(stern - direction * (drop + 1) * width * 0.16, y - height * (0.2 + lift * 0.45), Math.max(0.8, height * 0.06), 0, Math.PI * 2);
      sceneContext.fill();
    }
  }
  const bow = x + direction * width * 0.48;
  sceneContext.fillStyle = "rgba(255, 255, 255, .75)";
  sceneContext.beginPath();
  sceneContext.ellipse(bow, y, width * 0.08, Math.max(0.8, height * 0.06), 0, 0, Math.PI * 2);
  sceneContext.fill();
}

function drawVessels(time) {
  const seconds = REDUCED_MOTION ? 0 : time / 1000;
  for (const vessel of VESSELS) {
    const sprites = vesselSprites[vessel.kind];
    const sprite = vessel.direction > 0 ? sprites.right : sprites.left;
    const scale = 0.45 + vessel.along * 0.9;
    const width = sceneWidth * vessel.size * scale;
    const height = width * sprite.height / sprite.width;
    const span = sceneWidth + width * 4;
    const travelled = vessel.start * sceneWidth + vessel.direction * vessel.speed * scale * seconds;
    const x = ((travelled % span) + span) % span - width * 2;
    const bob = Math.sin(seconds * (vessel.kind === "jet" ? 6 : 1.6) + vessel.phase) * height * 0.04;
    const y = horizonY + (shoreY - horizonY) * vessel.along + bob;
    drawWake(x, y, width, height, vessel.direction, vessel.kind, time);
    sceneContext.drawImage(sprite, x - width / 2, y - height * 0.86, width, height);
  }
}

// ---------- the road ----------

// A thing at depth z stands at roadEnd + depth / z, so the lane marks, lamps and palms
// shrink and bunch up towards the end of the road and spread out as they come close. Lamps and palms take turns
// along the road; which one stands at a place follows from how far the road has
// travelled, not from the slot drawing it, so nothing changes into the other when the
// slots move up by one.
function drawLaneMarks() {
  const depth = sceneHeight - roadEndY;
  const centerX = sceneWidth / 2;
  const spacing = SCENE.markSpacing;
  const phase = travel % spacing;
  sceneContext.fillStyle = "#ffd65a";
  for (let mark = 0; mark < SCENE.laneMarks; mark += 1) {
    const zNear = (mark + 1) * spacing - phase;
    if (zNear <= 0.15) continue;
    const yNear = Math.min(sceneHeight, roadEndY + depth / zNear);
    const yFar = roadEndY + depth / (zNear + spacing * 0.45);
    if (yFar < sandY + 2) continue;
    const halfNear = Math.max(0.4, (yNear - roadEndY) / depth * 5);
    const halfFar = Math.max(0.4, (yFar - roadEndY) / depth * 5);
    sceneContext.beginPath();
    sceneContext.moveTo(centerX - halfFar, yFar);
    sceneContext.lineTo(centerX + halfFar, yFar);
    sceneContext.lineTo(centerX + halfNear, yNear);
    sceneContext.lineTo(centerX - halfNear, yNear);
    sceneContext.fill();
  }
}

function drawLamp(x, y, scale, side) {
  const height = sceneHeight * 0.3 * scale;
  const armX = x - side * height * 0.16;
  const headY = y - height;
  sceneContext.strokeStyle = SCENE.outline;
  sceneContext.lineCap = "round";
  sceneContext.lineWidth = Math.max(1, 6 * scale);
  sceneContext.beginPath();
  sceneContext.moveTo(x, y);
  sceneContext.lineTo(x, headY);
  sceneContext.quadraticCurveTo(x, headY - height * 0.05, armX, headY - height * 0.02);
  sceneContext.stroke();
  sceneContext.fillStyle = "#ffe9b0";
  sceneContext.beginPath();
  sceneContext.ellipse(armX, headY, Math.max(1.2, 9 * scale), Math.max(0.8, 4 * scale), 0, 0, Math.PI * 2);
  sceneContext.fill();
  const glow = height * 0.45;
  sceneContext.drawImage(lampGlow, armX - glow / 2, headY - glow / 2, glow, glow);
}

function drawRoadside() {
  const depth = sceneHeight - roadEndY;
  const centerX = sceneWidth / 2;
  const spacing = SCENE.roadsideSpacing;
  const phase = travel % spacing;
  const passed = Math.floor(travel / spacing);
  for (let item = SCENE.roadside - 1; item >= 0; item -= 1) {
    const z = (item + 1) * spacing - phase;
    const isLamp = (passed + item) % 2 === 1;
    if (z <= 0.35) continue;
    const y = roadEndY + depth / z;
    if (y < sandY + 3) continue;
    const { nearness, road, sidewalk } = roadAt(y);
    sceneContext.globalAlpha = Math.min(1, (y - sandY) / (depth * 0.06));
    for (const side of [-1, 1]) {
      const x = centerX + side * (road + (sidewalk - road) * 0.55);
      if (isLamp) {
        drawLamp(x, y, nearness, side);
      } else {
        const sprite = palmSprites[side < 0 ? 0 : 1];
        const height = sceneHeight * 0.36 * nearness;
        const width = height * sprite.width / sprite.height;
        sceneContext.drawImage(sprite, x - width / 2, y - height, width, height);
      }
    }
  }
  sceneContext.globalAlpha = 1;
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

// ---------- the city ----------

// Street-level perspective: a point X to the side of the street's centre line, h above
// the ground and z ahead stands at centre + X * half width / z across and at
// horizon + depth * (1 - h) / z down, so the camera height is h = 1 and z = 1 is the
// bottom of the screen. The street ends at the beach where the drive's sand begins.
const CITY = {
  street: 0.75,
  walk: 1.15,
  facade: 1.45,
  front: 2.4,
  near: 0.62,
  end: 3.5,
  words: ["HOTEL", "CAFE", "BAR", "OPEN", "MOTEL", "DINER", "DANCE", "VELA"],
};

function cityPoint(x, h, z) {
  return [
    sceneWidth / 2 + x * sceneWidth * 0.5 / z,
    horizonY + (sceneHeight - horizonY) * (1 - h) / z,
  ];
}

function polygon(context, points, fill, stroke) {
  context.beginPath();
  points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
  context.closePath();
  if (fill) {
    context.fillStyle = fill;
    context.fill();
  }
  if (stroke) {
    context.strokeStyle = stroke;
    context.lineWidth = 1.5;
    context.lineJoin = "round";
    context.stroke();
  }
}

// A quad on a facade, which runs along the street at x = side * facade, from depth
// z0 to z1 and from height h0 to h1.
function facadeQuad(side, z0, z1, h0, h1, inset = 0) {
  const x = side * (CITY.facade - inset);
  return [cityPoint(x, h0, z0), cityPoint(x, h1, z0), cityPoint(x, h1, z1), cityPoint(x, h0, z1)];
}

function paintStreet(context) {
  const end = CITY.end;
  const near = 0.3;
  polygon(context, [cityPoint(-CITY.facade, 0, end), cityPoint(CITY.facade, 0, end), cityPoint(CITY.facade, 0, near), cityPoint(-CITY.facade, 0, near)],
    verticalGradient(context, sandY, sceneHeight, SCENE.sidewalk));
  polygon(context, [cityPoint(-CITY.street, 0, end), cityPoint(CITY.street, 0, end), cityPoint(CITY.street, 0, near), cityPoint(-CITY.street, 0, near)],
    verticalGradient(context, sandY, sceneHeight, SCENE.asphalt));

  context.save();
  context.translate(sceneWidth / 2, sandY);
  context.scale(1.4, 1);
  const sheen = context.createRadialGradient(0, 0, 0, 0, 0, (sceneHeight - horizonY) * 0.8);
  sheen.addColorStop(0, "rgba(255, 150, 110, .4)");
  sheen.addColorStop(1, "rgba(255, 90, 150, 0)");
  context.fillStyle = sheen;
  context.fillRect(-sceneWidth, 0, sceneWidth * 2, sceneHeight);
  context.restore();

  for (const side of [-1, 1]) {
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(...cityPoint(side * CITY.street, 0, end));
    context.lineTo(...cityPoint(side * CITY.street, 0, near));
    context.stroke();
    polygon(context, [cityPoint(side * 0.012, 0, end), cityPoint(side * 0.03, 0, end), cityPoint(side * 0.03, 0, near), cityPoint(side * 0.012, 0, near)], "#ffd65a");
  }

  for (let stripe = -5; stripe <= 5; stripe += 1) {
    const x0 = stripe * 0.1 - 0.035;
    const x1 = stripe * 0.1 + 0.035;
    polygon(context, [cityPoint(x0, 0, 1.7), cityPoint(x1, 0, 1.7), cityPoint(x1, 0, 1.45), cityPoint(x0, 0, 1.45)], "rgba(255, 246, 250, .85)");
  }
}

// One building on one side of the street, from depth z0 to z1 and h tall: its front
// face towards the viewer, then the facade along the street, cel-shaded from a dark
// near end to a sunlit far end, with an outline, a cornice, floors of windows, shop
// windows under a striped awning, and sometimes a neon blade sign.
function paintCityBuilding(context, random, side, z0, z1, h) {
  const [lit, shade] = SCENE.facades[Math.floor(random() * SCENE.facades.length)];

  const frontInner = cityPoint(side * CITY.facade, 0, z0);
  const frontOuter = cityPoint(side * CITY.front, 0, z0);
  const frontTop = cityPoint(side * CITY.facade, h, z0)[1];
  polygon(context, [frontInner, [frontInner[0], frontTop], [frontOuter[0], frontTop], frontOuter], shade, SCENE.outline);

  const face = facadeQuad(side, z0, z1, 0, h);
  const gradient = context.createLinearGradient(face[0][0], 0, face[3][0], 0);
  gradient.addColorStop(0, shade);
  gradient.addColorStop(1, lit);
  polygon(context, face, gradient, SCENE.outline);
  polygon(context, facadeQuad(side, z0, z1, h - 0.08, h), "rgba(255, 220, 235, .45)");
  polygon(context, [cityPoint(side * CITY.facade, h, z1), cityPoint(side * CITY.facade, h, z0)], null, "rgba(255, 186, 160, .7)");

  const length = z1 - z0;
  const columns = Math.max(2, Math.round(length / 0.3));
  for (let floor = 1.15; floor < h - 0.35; floor += 0.42) {
    for (let column = 0; column < columns; column += 1) {
      const u0 = z0 + length * (column + 0.3) / columns;
      const u1 = z0 + length * (column + 0.7) / columns;
      const isLit = random() < 0.32;
      polygon(context, facadeQuad(side, u0, u1, floor, floor + 0.2),
        isLit ? SCENE.windows[random() < 0.8 ? 0 : Math.floor(random() * SCENE.windows.length)] : "rgba(30, 12, 58, .85)");
    }
  }

  const shops = Math.max(1, Math.round(length / 0.7));
  for (let shop = 0; shop < shops; shop += 1) {
    const u0 = z0 + length * (shop + 0.15) / shops;
    const u1 = z0 + length * (shop + 0.85) / shops;
    polygon(context, facadeQuad(side, u0, u1, 0.08, 0.62), random() < 0.7 ? "rgba(255, 214, 140, .85)" : "rgba(160, 240, 255, .7)", SCENE.outline);
  }

  const [first, second] = [["#ff5fa8", "#fff1f6"], ["#22c8e0", "#fff1f6"], ["#ffb43d", "#fff1f6"]][Math.floor(random() * 3)];
  const stripes = Math.max(4, Math.round(length * 10));
  for (let stripe = 0; stripe < stripes; stripe += 1) {
    const u0 = z0 + length * stripe / stripes;
    const u1 = z0 + length * (stripe + 1) / stripes;
    polygon(context, [
      cityPoint(side * CITY.facade, 0.92, u0), cityPoint(side * CITY.facade, 0.92, u1),
      cityPoint(side * (CITY.facade - 0.14), 0.7, u1), cityPoint(side * (CITY.facade - 0.14), 0.7, u0),
    ], stripe % 2 ? second : first);
  }
  polygon(context, [
    cityPoint(side * CITY.facade, 0.92, z0), cityPoint(side * CITY.facade, 0.92, z1),
    cityPoint(side * (CITY.facade - 0.14), 0.7, z1), cityPoint(side * (CITY.facade - 0.14), 0.7, z0),
  ], null, SCENE.outline);

  if (length > 0.6 && random() < 0.75) {
    const z = z0 + length * (0.3 + random() * 0.4);
    const [x1, bottom] = cityPoint(side * CITY.facade, 1.2, z);
    const [x2, top] = cityPoint(side * (CITY.facade - 0.13), Math.min(h - 0.2, 1.2 + 0.85 + random() * 0.35), z);
    neonSigns.push({
      x: Math.min(x1, x2), y: top, width: Math.abs(x2 - x1), height: bottom - top,
      word: CITY.words[Math.floor(random() * CITY.words.length)],
      color: random() < 0.5 ? SCENE.pink : SCENE.cyan,
      phase: random() * 10000,
    });
  }
}

// A neon blade sign, a dark board standing out from the facade with a glowing border
// and its word spelled down it.
function paintNeonSign(context, sign, dim) {
  const { x, y, width, height, word, color } = sign;
  context.save();
  context.fillStyle = "#1a0830";
  context.strokeStyle = SCENE.outline;
  context.lineWidth = 1.5;
  context.fillRect(x, y, width, height);
  context.strokeRect(x, y, width, height);
  const alpha = dim ? 0.35 : 1;
  context.shadowColor = `rgba(${color}, ${0.9 * alpha})`;
  context.shadowBlur = Math.max(4, width * 0.4);
  context.strokeStyle = `rgba(${color}, ${alpha})`;
  context.lineWidth = Math.max(1, width * 0.06);
  context.strokeRect(x + width * 0.14, y + width * 0.14, width * 0.72, height - width * 0.28);
  const size = Math.min(width * 0.5, (height - width * 0.4) / word.length * 0.9);
  context.font = `700 ${size}px "Exo 2", sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = `rgba(255, 240, 250, ${alpha})`;
  const step = (height - width * 0.4) / word.length;
  [...word].forEach((letter, index) => context.fillText(letter, x + width / 2, y + width * 0.2 + step * (index + 0.5)));
  context.restore();
}

function paintCityLamp(context, side, z) {
  const [x, y] = cityPoint(side * CITY.walk, 0, z);
  const [, headY] = cityPoint(side * CITY.walk, 1.7, z);
  const armX = cityPoint(side * (CITY.walk - 0.18), 1.7, z)[0];
  const scale = 1 / z;
  context.strokeStyle = SCENE.outline;
  context.lineCap = "round";
  context.lineWidth = Math.max(1.5, 7 * scale);
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x, headY);
  context.quadraticCurveTo(x, headY - 12 * scale, armX, headY - 4 * scale);
  context.stroke();
  context.fillStyle = "#ffe9b0";
  context.beginPath();
  context.ellipse(armX, headY, Math.max(2, 14 * scale), Math.max(1, 6 * scale), 0, 0, Math.PI * 2);
  context.fill();
  const glow = (y - headY) * 0.7;
  context.drawImage(lampGlow, armX - glow / 2, headY - glow / 2, glow, glow);
}

function paintCity(context) {
  neonSigns = [];
  paintBeach(context);
  paintStreet(context);
  const random = seeded(1986);
  for (const side of [-1, 1]) {
    const blocks = [];
    let z = CITY.near;
    while (z < CITY.end - 0.3) {
      const length = 0.55 + random() * 0.9;
      blocks.push([z, Math.min(CITY.end - 0.2, z + length), 2.2 + random() * 2.6]);
      z += length;
    }
    for (const [z0, z1, h] of blocks.reverse()) paintCityBuilding(context, random, side, z0, z1, h);
  }
  for (const sign of neonSigns) paintNeonSign(context, sign, false);

  for (let index = 0; index < 8; index += 1) {
    const z = CITY.end - 0.35 - index * 0.45;
    if (z < 0.7) break;
    for (const side of [-1, 1]) {
      if (index % 2) {
        paintCityLamp(context, side, z);
      } else {
        const sprite = palmSprites[side < 0 ? 1 : 0];
        const [x, y] = cityPoint(side * CITY.walk, 0, z);
        const height = (y - cityPoint(side * CITY.walk, 2.5, z)[1]);
        const width = height * sprite.width / sprite.height;
        context.drawImage(sprite, x - width / 2, y - height, width, height);
      }
    }
  }
}

// Each sign now and then flickers off for a moment, like a tube about to go.
function drawNeonFlicker(time) {
  if (REDUCED_MOTION) return;
  for (const sign of neonSigns) {
    const cycle = (time + sign.phase) % 9000;
    if (cycle > 160 && !(cycle > 300 && cycle < 380)) continue;
    paintNeonSign(sceneContext, sign, true);
  }
}

function drawCity(time) {
  sceneContext.drawImage(skyLayer.canvas, 0, 0);
  drawStars(time);
  drawShootingStar(time);
  drawClouds(time);
  drawGlints(time);
  drawVessels(time);
  sceneContext.drawImage(cityLayer.canvas, 0, 0);
  drawNeonFlicker(time);
}

function ensureCity() {
  if (cityPainted) return;
  cityLayer.context.clearRect(0, 0, sceneWidth, sceneHeight);
  paintCity(cityLayer.context);
  cityPainted = true;
}

// ---------- the arrival ----------

const ARRIVAL_MS = 1700;

function smoothstep(from, to, value) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

// The drive speeds up and the view rushes towards the end of the road, then the city
// fades in, settling from slightly close to where it stands.
function drawArrival(time) {
  const progress = Math.min(1, (time - arrival.started) / ARRIVAL_MS);
  const rush = Math.pow(Math.min(1, progress / 0.85), 3);
  const zoom = 1 + rush * 2.4;
  sceneContext.save();
  sceneContext.translate(sceneWidth / 2, sandY);
  sceneContext.scale(zoom, zoom);
  sceneContext.translate(-sceneWidth / 2, -sandY);
  drawScene(time);
  sceneContext.restore();

  const reveal = smoothstep(0.5, 1, progress);
  if (reveal > 0) {
    const settle = 1 + (1 - reveal) * 0.12;
    sceneContext.save();
    sceneContext.globalAlpha = reveal;
    sceneContext.translate(sceneWidth / 2, sandY);
    sceneContext.scale(settle, settle);
    sceneContext.translate(-sceneWidth / 2, -sandY);
    drawCity(time);
    sceneContext.restore();
  }

  if (progress >= 1) {
    mode = "city";
    const done = arrival.done;
    arrival = null;
    done();
  }
}

// Called by the gate: the drive while signed out, the city once in.
function showDriveScene() {
  mode = "drive";
  arrival = null;
}

function showCityScene() {
  if (!sceneContext) return;
  ensureCity();
  mode = "city";
  arrival = null;
  drawCity(performance.now());
}

function travelToCity() {
  if (!sceneContext || REDUCED_MOTION || document.hidden) {
    showCityScene();
    return Promise.resolve();
  }
  ensureCity();
  return new Promise((done) => {
    arrival = { started: performance.now(), done };
    mode = "arrival";
  });
}

// ---------- frames ----------

function paintLayers() {
  for (const layer of [skyLayer, landLayer, foregroundLayer, cityLayer]) {
    layer.canvas.width = sceneWidth;
    layer.canvas.height = sceneHeight;
  }
  horizonY = Math.round(sceneHeight * SCENE.horizon);
  shoreY = Math.round(horizonY + (sceneHeight - horizonY) * 0.2);
  sandY = Math.round(shoreY + (sceneHeight - horizonY) * 0.08);
  roadEndY = sandY - 2;
  paintSky(skyLayer.context);
  paintSun(skyLayer.context);
  paintSea(skyLayer.context);
  paintLand(landLayer.context);
  paintForeground(foregroundLayer.context);
  cityPainted = false;
  if (mode !== "drive") ensureCity();
}

function drawScene(time) {
  sceneContext.drawImage(skyLayer.canvas, 0, 0);
  drawStars(time);
  drawShootingStar(time);
  drawClouds(time);
  drawGlints(time);
  drawVessels(time);
  sceneContext.drawImage(landLayer.canvas, 0, 0);
  drawBeacons(time);
  drawLaneMarks();
  drawRoadside();
  sceneContext.drawImage(foregroundLayer.canvas, 0, 0);
}

function resizeScene() {
  sceneWidth = sceneEl.width = window.innerWidth;
  sceneHeight = sceneEl.height = window.innerHeight;
  paintLayers();
  placeStars();
  placeClouds();
  placeGlints();
  drawFrame(performance.now());
}

function drawFrame(time) {
  if (mode === "arrival") drawArrival(time);
  else if (mode === "city") drawCity(time);
  else drawScene(time);
}

function animateScene(time) {
  requestAnimationFrame(animateScene);
  if (document.hidden || time - lastFrame < SCENE.frameMs) return;
  const elapsed = lastFrame ? Math.min(time - lastFrame, 100) : 0;
  lastFrame = time;
  const boost = arrival ? 1 + 30 * Math.pow(Math.min(1, (time - arrival.started) / ARRIVAL_MS), 2) : 1;
  if (mode !== "city") travel = (travel + SCENE.speed * boost * elapsed / 1000) % 600;
  drawFrame(time);
}

if (sceneContext) {
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resizeScene, 120);
  });
  paintSprites();
  resizeScene();
  nextShootingStar = performance.now() + 3000;
  if (!REDUCED_MOTION) requestAnimationFrame(animateScene);
}
