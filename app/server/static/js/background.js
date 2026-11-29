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
let cityLife = { windows: [], flags: [], openSigns: [], marquee: [], strings: [], puddles: [], lights: [] };
let cityBuildings = [];
let cityFront = [];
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

  context.save();
  context.beginPath();
  context.rect(0, 0, sceneWidth, horizonY);
  context.clip();
  const rays = 18;
  for (let ray = 0; ray < rays; ray += 1) {
    const angle = Math.PI + (Math.PI * (ray + 0.25)) / rays;
    const spread = Math.PI / rays * 0.3;
    const reach = Math.max(sceneWidth, sceneHeight);
    const beam = context.createRadialGradient(x, y, radius, x, y, reach * 0.7);
    beam.addColorStop(0, "rgba(255, 196, 140, .07)");
    beam.addColorStop(0.6, "rgba(255, 196, 140, .025)");
    beam.addColorStop(1, "rgba(255, 196, 140, 0)");
    context.fillStyle = beam;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + Math.cos(angle - spread) * reach, y + Math.sin(angle - spread) * reach);
    context.lineTo(x + Math.cos(angle + spread) * reach, y + Math.sin(angle + spread) * reach);
    context.closePath();
    context.fill();
  }
  context.restore();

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

// Cartoon clouds: puffy heaps with a flat base, dark violet on top and lit pink from
// below by the sun, and between them a few long thin streaks. All drift slowly.
function puffyCloud(random, width) {
  const height = width * 0.34;
  const sprite = document.createElement("canvas");
  sprite.width = Math.ceil(width);
  sprite.height = Math.ceil(height);
  const context = sprite.getContext("2d");
  const base = height * 0.92;
  context.beginPath();
  const puffs = 5 + Math.floor(random() * 3);
  for (let puff = 0; puff < puffs; puff += 1) {
    const along = (puff + 0.5) / puffs;
    const radius = height * (0.22 + 0.3 * Math.sin(Math.PI * along)) * (0.8 + random() * 0.3);
    const centerX = width * (0.1 + 0.8 * along);
    context.moveTo(centerX + radius, base - radius * 0.6);
    context.arc(centerX, base - radius * 0.6, radius, 0, Math.PI * 2);
  }
  context.rect(width * 0.08, base - height * 0.25, width * 0.84, height * 0.25);
  context.save();
  context.clip();
  context.fillStyle = verticalGradient(context, 0, base, ["#4a1f6e", "#9a3a8a", "#ff8fb8"]);
  context.fillRect(0, 0, width, base);
  context.restore();
  context.globalCompositeOperation = "destination-out";
  context.fillRect(0, base, width, height - base);
  return sprite;
}

function streakCloud(random, width) {
  const height = 6 + random() * 8;
  const sprite = document.createElement("canvas");
  sprite.width = Math.ceil(width);
  sprite.height = Math.ceil(height * 3);
  const context = sprite.getContext("2d");
  const gradient = context.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, "rgba(255, 130, 190, 0)");
  gradient.addColorStop(0.5, "rgba(255, 130, 190, .45)");
  gradient.addColorStop(1, "rgba(255, 130, 190, 0)");
  context.fillStyle = gradient;
  context.beginPath();
  context.ellipse(width / 2, height * 1.5, width / 2, height / 2, 0, 0, Math.PI * 2);
  context.fill();
  return sprite;
}

function placeClouds() {
  const random = seeded(808);
  clouds = Array.from({ length: SCENE.clouds + 3 }, (_, index) => {
    const puffy = index % 3 !== 2;
    const width = puffy ? sceneWidth * (0.1 + random() * 0.12) : sceneWidth * (0.25 + random() * 0.25);
    return {
      sprite: puffy ? puffyCloud(random, width) : streakCloud(random, width),
      x: random() * sceneWidth,
      y: horizonY * (puffy ? 0.12 + random() * 0.45 : 0.35 + random() * 0.45),
      speed: 3 + random() * 7,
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

  const band = sandY - shoreY;
  paintLifeguardHut(context, sceneWidth * 0.425, shoreY + band * 0.75, band * 1.5);
  paintVolleyballNet(context, sceneWidth * 0.58, shoreY + band * 0.8, band * 0.9);
}

// A pastel lifeguard hut on stilts with a ramp, a striped roof and a red flag.
function paintLifeguardHut(context, x, baseY, height) {
  const width = height * 0.9;
  context.strokeStyle = SCENE.outline;
  context.lineWidth = 1.2;
  context.beginPath();
  for (const leg of [-0.35, 0.35]) {
    context.moveTo(x + leg * width, baseY);
    context.lineTo(x + leg * width * 0.8, baseY - height * 0.45);
  }
  context.moveTo(x + width * 0.4, baseY - height * 0.42);
  context.lineTo(x + width * 0.95, baseY);
  context.stroke();
  context.fillStyle = "#7ff0e0";
  context.fillRect(x - width * 0.38, baseY - height * 0.8, width * 0.76, height * 0.36);
  context.strokeRect(x - width * 0.38, baseY - height * 0.8, width * 0.76, height * 0.36);
  context.fillStyle = "#ff5fa8";
  context.fillRect(x - width * 0.38, baseY - height * 0.66, width * 0.76, height * 0.07);
  context.beginPath();
  context.moveTo(x - width * 0.48, baseY - height * 0.8);
  context.lineTo(x, baseY - height * 0.98);
  context.lineTo(x + width * 0.48, baseY - height * 0.8);
  context.closePath();
  context.fillStyle = "#ffb43d";
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(x, baseY - height * 0.98);
  context.lineTo(x, baseY - height * 1.25);
  context.stroke();
  context.fillStyle = "#ff3355";
  context.fillRect(x, baseY - height * 1.25, width * 0.22, height * 0.1);
}

function paintVolleyballNet(context, x, baseY, height) {
  const half = height * 1.3;
  context.strokeStyle = SCENE.outline;
  context.lineWidth = 1.2;
  context.beginPath();
  context.moveTo(x - half, baseY);
  context.lineTo(x - half, baseY - height);
  context.moveTo(x + half, baseY);
  context.lineTo(x + half, baseY - height);
  context.stroke();
  context.strokeStyle = "rgba(255, 246, 250, .8)";
  context.lineWidth = 0.8;
  context.beginPath();
  for (let row = 0; row <= 3; row += 1) {
    const y = baseY - height * (0.55 + row * 0.13);
    context.moveTo(x - half, y);
    context.lineTo(x + half, y);
  }
  for (let column = 1; column < 8; column += 1) {
    const netX = x - half + (half * 2 * column) / 8;
    context.moveTo(netX, baseY - height * 0.55);
    context.lineTo(netX, baseY - height * 0.94);
  }
  context.stroke();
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

// ---------- the traffic and the passers-by ----------

// A retro sports car from behind: a pink wedge, a dark rear window catching the
// sunset, a full-width tail light bar, a plate and the tyres.
function paintCarRear(context) {
  outlined(context, "#2a1240", () => context.roundRect(18, 92, 46, 34, 8));
  outlined(context, "#2a1240", () => context.roundRect(176, 92, 46, 34, 8));
  outlined(context, "#ff5fa8", () => {
    context.moveTo(10, 104);
    context.lineTo(14, 70);
    context.quadraticCurveTo(40, 58, 70, 56);
    context.lineTo(84, 30);
    context.quadraticCurveTo(120, 22, 156, 30);
    context.lineTo(170, 56);
    context.quadraticCurveTo(200, 58, 226, 70);
    context.lineTo(230, 104);
    context.closePath();
  });
  outlined(context, "#2b2050", () => {
    context.moveTo(90, 34);
    context.quadraticCurveTo(120, 28, 150, 34);
    context.lineTo(160, 54);
    context.lineTo(80, 54);
    context.closePath();
  });
  context.fillStyle = "rgba(255, 170, 200, .45)";
  context.fillRect(96, 38, 20, 3);
  context.fillStyle = "#c13f8f";
  context.fillRect(14, 86, 212, 18);
  outlined(context, "#ff3355", () => context.roundRect(22, 70, 196, 12, 4));
  context.fillStyle = "#ffd0d8";
  context.fillRect(30, 74, 30, 4);
  context.fillRect(180, 74, 30, 4);
  outlined(context, "#fff1f6", () => context.roundRect(100, 88, 40, 13, 2));
}

// The same car from the front: a cyan body, pop-up headlights, a dark windscreen with
// a streak of sky in it and a grille.
function paintCarFront(context) {
  outlined(context, "#2a1240", () => context.roundRect(18, 92, 46, 34, 8));
  outlined(context, "#2a1240", () => context.roundRect(176, 92, 46, 34, 8));
  outlined(context, "#22c8e0", () => {
    context.moveTo(10, 106);
    context.lineTo(14, 74);
    context.quadraticCurveTo(40, 62, 74, 60);
    context.lineTo(88, 32);
    context.quadraticCurveTo(120, 24, 152, 32);
    context.lineTo(166, 60);
    context.quadraticCurveTo(200, 62, 226, 74);
    context.lineTo(230, 106);
    context.closePath();
  });
  outlined(context, "#2b2050", () => {
    context.moveTo(92, 36);
    context.quadraticCurveTo(120, 30, 148, 36);
    context.lineTo(158, 58);
    context.lineTo(82, 58);
    context.closePath();
  });
  context.fillStyle = "rgba(255, 170, 200, .5)";
  context.fillRect(100, 42, 26, 3);
  context.fillStyle = "#1890aa";
  context.fillRect(14, 90, 212, 16);
  outlined(context, "#fff6d0", () => context.roundRect(24, 72, 44, 13, 3));
  outlined(context, "#fff6d0", () => context.roundRect(172, 72, 44, 13, 3));
  outlined(context, "#2a1240", () => context.roundRect(90, 76, 60, 10, 2));
}

// A roller skater seen from behind, in two strides.
function paintSkater(context, stride) {
  const step = stride ? 7 : -7;
  context.lineCap = "round";
  context.strokeStyle = "#f2c09a";
  context.lineWidth = 6;
  context.beginPath();
  context.moveTo(18, 52);
  context.lineTo(18 - step, 72);
  context.moveTo(26, 52);
  context.lineTo(26 + step, 72);
  context.stroke();
  outlined(context, "#fff1f6", () => context.roundRect(9 - step, 70, 14, 6, 3));
  outlined(context, "#fff1f6", () => context.roundRect(21 + step, 70, 14, 6, 3));
  outlined(context, "#22c8e0", () => context.roundRect(12, 40, 20, 14, 4));
  outlined(context, "#ff5fa8", () => context.roundRect(10, 18, 24, 24, 6));
  context.strokeStyle = "#f2c09a";
  context.lineWidth = 5;
  context.beginPath();
  context.moveTo(10, 24);
  context.lineTo(3, 38 + step * 0.6);
  context.moveTo(34, 24);
  context.lineTo(41, 38 - step * 0.6);
  context.stroke();
  outlined(context, "#3a1a10", () => context.arc(22, 11, 8, 0, Math.PI * 2));
  outlined(context, "#ffd65a", () => context.roundRect(13, 2, 18, 6, 3));
}

// A roadside billboard on two posts: a dark board with a neon border and the name.
function paintBillboard(context) {
  outlined(context, "#2a1240", () => context.rect(60, 150, 12, 70));
  outlined(context, "#2a1240", () => context.rect(228, 150, 12, 70));
  outlined(context, "#1d0a36", () => context.roundRect(8, 12, 284, 142, 10));
  context.save();
  context.shadowColor = "rgba(255, 63, 164, .9)";
  context.shadowBlur = 14;
  context.strokeStyle = "#ff5fa8";
  context.lineWidth = 4;
  context.strokeRect(20, 24, 260, 118);
  context.font = '400 58px "Monoton", "Exo 2", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#ffd6ec";
  context.fillText("VELA47", 150, 72);
  context.shadowColor = "rgba(34, 228, 240, .9)";
  context.font = '700 18px "Exo 2", sans-serif';
  context.fillStyle = "#a8f4ff";
  context.fillText("AGENTS · DOCUMENTS · CODE", 150, 120);
  context.restore();
}

// A blimp: a lavender envelope, fins, a gondola and a glowing screen with the name.
function paintBlimp(context) {
  outlined(context, "#8a5aa8", () => {
    context.moveTo(30, 52);
    context.lineTo(6, 24);
    context.lineTo(22, 22);
    context.lineTo(48, 44);
    context.closePath();
  });
  outlined(context, "#8a5aa8", () => {
    context.moveTo(30, 62);
    context.lineTo(6, 92);
    context.lineTo(22, 94);
    context.lineTo(48, 70);
    context.closePath();
  });
  const body = context.createLinearGradient(0, 14, 0, 104);
  body.addColorStop(0, "#f4e6ff");
  body.addColorStop(0.6, "#c7a6e6");
  body.addColorStop(1, "#7a4c9e");
  outlined(context, body, () => context.ellipse(140, 58, 112, 44, 0, 0, Math.PI * 2));
  outlined(context, "#5a3a7e", () => context.roundRect(118, 98, 46, 14, 5));
  outlined(context, "#1d0a36", () => context.roundRect(84, 38, 112, 36, 6));
  context.save();
  context.shadowColor = "rgba(255, 63, 164, .9)";
  context.shadowBlur = 10;
  context.font = '400 26px "Monoton", "Exo 2", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#ffd6ec";
  context.fillText("VELA47", 140, 57);
  context.restore();
}

function spriteOf(width, height, paint) {
  const sprite = document.createElement("canvas");
  sprite.width = width;
  sprite.height = height;
  paint(sprite.getContext("2d"));
  return sprite;
}

let carSprites = {};
let skaterSprites = [];
let billboardSprite = null;
let blimpSprite = null;

function paintLifeSprites() {
  paintTailGlow();
  carSprites = { rear: spriteOf(240, 130, paintCarRear), front: spriteOf(240, 130, paintCarFront) };
  skaterSprites = [0, 1].map((stride) => spriteOf(46, 80, (context) => paintSkater(context, stride)));
  billboardSprite = spriteOf(300, 222, paintBillboard);
  blimpSprite = spriteOf(256, 116, paintBlimp);
}

// Where a thing X road half widths from the centre line, z ahead, stands on screen,
// and how near it is (1 at the bottom of the screen).
function roadProject(x, z) {
  const depth = sceneHeight - roadEndY;
  const y = roadEndY + depth / z;
  const { nearness, road } = roadAt(y);
  return { x: sceneWidth / 2 + x * road, y, nearness, road };
}

// The slots a repeating thing fills along the road: every period ahead, moving with the
// road, each with a stable id for its place so its looks do not change as it nears.
function* roadSlots(period, count, offset = 0) {
  const shifted = travel + offset;
  const phase = shifted % period;
  const passed = Math.floor(shifted / period);
  for (let slot = count - 1; slot >= 0; slot -= 1) {
    const z = (slot + 1) * period - phase;
    if (z <= 0.3) continue;
    const point = roadProject(0, z);
    if (point.y < sandY + 3) continue;
    yield { z, id: passed + slot, fade: Math.min(1, (point.y - sandY) / ((sceneHeight - roadEndY) * 0.06)) };
  }
}

function roadQuad(points) {
  sceneContext.beginPath();
  points.forEach(([x, z], index) => {
    const point = roadProject(x, z);
    if (index) sceneContext.lineTo(point.x, point.y);
    else sceneContext.moveTo(point.x, point.y);
  });
  sceneContext.closePath();
}

// Sidewalk slabs and a pink and white curb that run with the road, and on the asphalt
// cracks, manhole covers and arrows painted in the lane ahead.
function drawRoadSurface() {
  for (const { z, id, fade } of roadSlots(0.22, 30)) {
    sceneContext.globalAlpha = fade;
    for (const side of [-1, 1]) {
      const near = roadProject(side, z);
      const far = roadProject(side, z + 0.22);
      const outer = roadAt(near.y).sidewalk;
      sceneContext.strokeStyle = "rgba(110, 40, 90, .35)";
      sceneContext.lineWidth = Math.max(0.6, near.nearness * 2);
      sceneContext.beginPath();
      sceneContext.moveTo(near.x, near.y);
      sceneContext.lineTo(sceneWidth / 2 + side * outer, near.y);
      sceneContext.stroke();
      sceneContext.strokeStyle = id % 2 ? "#fff1f6" : "#ff6fb0";
      sceneContext.lineWidth = Math.max(1, near.nearness * 7);
      sceneContext.beginPath();
      sceneContext.moveTo(near.x + side * near.nearness * 4, near.y);
      sceneContext.lineTo(far.x + side * far.nearness * 4, far.y);
      sceneContext.stroke();
    }
  }

  for (const { z, id, fade } of roadSlots(1.7, 6, 0.4)) {
    const random = seeded(id * 31 + 7);
    sceneContext.globalAlpha = fade * 0.8;
    sceneContext.strokeStyle = "rgba(8, 3, 16, .55)";
    sceneContext.lineWidth = Math.max(0.6, roadProject(0, z).nearness * 2.2);
    sceneContext.beginPath();
    let x = (random() * 2 - 1) * 0.8;
    let depth = z;
    const start = roadProject(x, depth);
    sceneContext.moveTo(start.x, start.y);
    for (let bend = 0; bend < 4; bend += 1) {
      x += (random() - 0.5) * 0.25;
      depth += 0.06 + random() * 0.08;
      const point = roadProject(x, depth);
      sceneContext.lineTo(point.x, point.y);
    }
    sceneContext.stroke();
  }

  for (const { z, fade } of roadSlots(3.1, 4, 1.1)) {
    const point = roadProject(-0.42, z);
    const radius = point.road * 0.12;
    sceneContext.globalAlpha = fade;
    sceneContext.fillStyle = "#1d1530";
    sceneContext.strokeStyle = "rgba(255, 200, 230, .35)";
    sceneContext.lineWidth = Math.max(0.6, point.nearness * 2);
    sceneContext.beginPath();
    sceneContext.ellipse(point.x, point.y, radius, radius * 0.3, 0, 0, Math.PI * 2);
    sceneContext.fill();
    sceneContext.stroke();
  }

  for (const { z, fade } of roadSlots(2.6, 5, 2)) {
    sceneContext.globalAlpha = fade * 0.85;
    sceneContext.fillStyle = "#fff6fa";
    roadQuad([[0.44, z], [0.52, z], [0.52, z + 0.16], [0.6, z + 0.16], [0.48, z + 0.26], [0.36, z + 0.16], [0.44, z + 0.16]]);
    sceneContext.fill();
  }
  sceneContext.globalAlpha = 1;
}

const ONCOMING = [{ start: 3, speed: 2.4 }, { start: 8.5, speed: 2.1 }];

function drawCar(sprite, point, lights, glowColor) {
  const width = point.road * 0.62;
  const height = width * sprite.height / sprite.width;
  sceneContext.drawImage(sprite, point.x - width / 2, point.y - height, width, height);
  const glow = width * 0.42;
  for (const fraction of lights) {
    const x = point.x - width / 2 + width * fraction;
    const y = point.y - height * 0.4;
    sceneContext.drawImage(glowColor, x - glow / 2, y - glow / 2, glow, glow);
  }
}

let tailGlow = null;

function paintTailGlow() {
  tailGlow = spriteOf(64, 64, (context) => {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255, 90, 110, .9)");
    gradient.addColorStop(1, "rgba(255, 60, 90, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  });
}

// One car ahead in our lane, keeping its distance with its tail lights on, and cars
// coming the other way with their headlights throwing light on the road before them.
function drawTraffic(time) {
  const seconds = time / 1000;
  const cars = [];
  for (const car of ONCOMING) {
    const period = 11;
    const raw = car.start - travel - car.speed * seconds;
    const z = ((raw % period) + period) % period + 0.35;
    cars.push({ z, oncoming: true });
  }
  cars.push({ z: 2.2 + 0.35 * Math.sin(seconds * 0.23), oncoming: false });
  cars.sort((a, b) => b.z - a.z);

  for (const car of cars) {
    const point = roadProject(car.oncoming ? -0.48 : 0.48, car.z);
    if (point.y < sandY + 3) continue;
    sceneContext.globalAlpha = Math.min(1, (point.y - sandY) / ((sceneHeight - roadEndY) * 0.06));
    if (car.oncoming) {
      const beam = sceneContext.createLinearGradient(0, point.y, 0, point.y + point.road * 0.9);
      beam.addColorStop(0, "rgba(255, 246, 200, .32)");
      beam.addColorStop(1, "rgba(255, 246, 200, 0)");
      sceneContext.fillStyle = beam;
      sceneContext.beginPath();
      sceneContext.moveTo(point.x - point.road * 0.26, point.y);
      sceneContext.lineTo(point.x + point.road * 0.26, point.y);
      sceneContext.lineTo(point.x + point.road * 0.5, point.y + point.road * 0.9);
      sceneContext.lineTo(point.x - point.road * 0.5, point.y + point.road * 0.9);
      sceneContext.fill();
      drawCar(carSprites.front, point, [0.19, 0.81], lampGlow);
    } else {
      const shine = sceneContext.createLinearGradient(0, point.y, 0, point.y + point.road * 0.35);
      shine.addColorStop(0, "rgba(255, 60, 90, .3)");
      shine.addColorStop(1, "rgba(255, 60, 90, 0)");
      sceneContext.fillStyle = shine;
      sceneContext.fillRect(point.x - point.road * 0.28, point.y, point.road * 0.56, point.road * 0.35);
      drawCar(carSprites.rear, point, [0.2, 0.8], tailGlow);
    }
  }
  sceneContext.globalAlpha = 1;
}

// Two roller skaters on the sidewalks, slower than the drive, so they come back
// towards the viewer and pass.
function drawSkaters(time) {
  const seconds = time / 1000;
  for (const [side, start] of [[1, 2], [-1, 5.5]]) {
    const period = 9;
    const raw = start - travel + 0.25 * seconds;
    const z = ((raw % period) + period) % period + 0.45;
    const point = roadProject(side * 1.16, z);
    if (point.y < sandY + 3) continue;
    const sprite = skaterSprites[Math.floor(seconds * 3 + start) % 2];
    const height = sceneHeight * 0.1 * point.nearness;
    const width = height * sprite.width / sprite.height;
    sceneContext.globalAlpha = Math.min(1, (point.y - sandY) / ((sceneHeight - roadEndY) * 0.06));
    sceneContext.drawImage(sprite, point.x - width / 2, point.y - height, width, height);
  }
  sceneContext.globalAlpha = 1;
}

function drawBillboards() {
  for (const { z, id, fade } of roadSlots(7.5, 3, 3)) {
    const side = id % 2 ? 1 : -1;
    const point = roadProject(side * 2.1, z);
    const height = sceneHeight * 0.26 * point.nearness;
    const width = height * billboardSprite.width / billboardSprite.height;
    sceneContext.globalAlpha = fade;
    sceneContext.drawImage(billboardSprite, point.x - width / 2, point.y - height, width, height);
  }
  sceneContext.globalAlpha = 1;
}

// Gulls gliding over the sea, wings flapping now and then.
const GULLS = [
  { start: 0.1, y: 0.62, speed: 22, size: 7, phase: 0 },
  { start: 0.18, y: 0.66, speed: 22, size: 6, phase: 1.2 },
  { start: 0.6, y: 0.5, speed: -15, size: 9, phase: 2.1 },
  { start: 0.82, y: 0.72, speed: 30, size: 5, phase: 3.3 },
  { start: 0.4, y: 0.8, speed: -26, size: 5, phase: 4.4 },
];

function drawGulls(time) {
  const seconds = REDUCED_MOTION ? 0 : time / 1000;
  sceneContext.strokeStyle = "#2a0f3a";
  sceneContext.lineCap = "round";
  sceneContext.lineWidth = 1.6;
  for (const gull of GULLS) {
    const span = sceneWidth + 80;
    const x = ((gull.start * sceneWidth + gull.speed * seconds) % span + span) % span - 40;
    const y = horizonY * gull.y + Math.sin(seconds * 0.7 + gull.phase) * 6;
    const flap = Math.sin(seconds * 7 + gull.phase) * 0.6;
    const size = gull.size;
    sceneContext.beginPath();
    sceneContext.moveTo(x - size, y - size * (0.25 + flap * 0.5));
    sceneContext.quadraticCurveTo(x - size * 0.45, y - size * 0.55, x, y);
    sceneContext.quadraticCurveTo(x + size * 0.45, y - size * 0.55, x + size, y - size * (0.25 + flap * 0.5));
    sceneContext.stroke();
  }
}

function drawBlimp(time) {
  const seconds = REDUCED_MOTION ? 0 : time / 1000;
  const width = Math.min(220, sceneWidth * 0.13);
  const height = width * blimpSprite.height / blimpSprite.width;
  const span = sceneWidth + width * 2;
  const x = ((sceneWidth * 0.15 + seconds * 9) % span) - width;
  const y = sceneHeight * 0.1 + Math.sin(seconds * 0.5) * 4;
  sceneContext.drawImage(blimpSprite, x, y, width, height);
  if (Math.floor(seconds * 1.2) % 2) {
    sceneContext.drawImage(tailGlow, x + width * 0.55 - 6, y + height * 0.92 - 6, 12, 12);
  }
}

// Warm specks of dust drifting up through the lamp light.
let dust = [];

function placeDust() {
  const random = seeded(606);
  dust = Array.from({ length: 46 }, () => ({
    x: random(),
    y: random(),
    size: 1 + random() * 1.8,
    speed: 4 + random() * 10,
    sway: 6 + random() * 14,
    phase: random() * Math.PI * 2,
  }));
}

function drawDust(time) {
  const seconds = REDUCED_MOTION ? 0 : time / 1000;
  const top = sandY;
  const range = sceneHeight - top;
  for (const speck of dust) {
    const y = top + ((speck.y * range - speck.speed * seconds) % range + range) % range;
    const x = speck.x * sceneWidth + Math.sin(seconds * 0.6 + speck.phase) * speck.sway;
    const twinkle = 0.25 + 0.6 * Math.abs(Math.sin(seconds * 1.3 + speck.phase));
    sceneContext.fillStyle = `rgba(255, 224, 160, ${twinkle})`;
    sceneContext.fillRect(x, y, speck.size, speck.size);
  }
}

// The large palms in the foreground, each a sprite that sways gently about its base.
let foregroundPalms = [];

function paintForegroundPalms() {
  const palm = Math.min(sceneHeight * 0.78, 700);
  foregroundPalms = [[0.035, palm, 0.55, 0], [0.97, palm * 0.92, -0.5, 1.7]].map(([at, height, lean, phase]) => {
    const sprite = spriteOf(Math.ceil(height * 1.8), Math.ceil(height * 1.3), (context) => {
      paintPalm(context, height * 0.9, height * 1.3, height, lean, true);
    });
    return { sprite, x: sceneWidth * at, y: sceneHeight + 10, phase };
  });
}

function drawForegroundPalms(time) {
  const seconds = REDUCED_MOTION ? 0 : time / 1000;
  for (const palm of foregroundPalms) {
    const angle = Math.sin(seconds * 0.6 + palm.phase) * 0.012 + Math.sin(seconds * 1.7 + palm.phase) * 0.004;
    sceneContext.save();
    sceneContext.translate(palm.x, palm.y);
    sceneContext.rotate(angle);
    sceneContext.drawImage(palm.sprite, -palm.sprite.width / 2, -palm.sprite.height);
    sceneContext.restore();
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
        const pool = road * 0.9;
        sceneContext.save();
        sceneContext.translate(x - side * road * 0.25, y);
        sceneContext.scale(1, 0.28);
        sceneContext.globalAlpha *= 0.55;
        sceneContext.drawImage(lampGlow, -pool / 2, -pool / 2, pool, pool);
        sceneContext.restore();
        drawLamp(x, y, nearness, side);
      } else {
        const bed = (sidewalk - road) * 0.42;
        sceneContext.fillStyle = "#f1d4e2";
        sceneContext.strokeStyle = SCENE.outline;
        sceneContext.lineWidth = Math.max(0.6, nearness * 1.5);
        sceneContext.beginPath();
        sceneContext.ellipse(x, y, bed, bed * 0.3, 0, 0, Math.PI * 2);
        sceneContext.fill();
        sceneContext.stroke();
        sceneContext.fillStyle = "#3a1f34";
        sceneContext.beginPath();
        sceneContext.ellipse(x, y, bed * 0.78, bed * 0.22, 0, 0, Math.PI * 2);
        sceneContext.fill();
        sceneContext.fillStyle = "#3f9a7a";
        for (const [dx, dy] of [[-0.45, -0.05], [0.4, 0], [-0.15, 0.08], [0.2, -0.08]]) {
          sceneContext.beginPath();
          sceneContext.ellipse(x + bed * dx, y + bed * dy, bed * 0.16, bed * 0.07, 0, 0, Math.PI * 2);
          sceneContext.fill();
        }
        const sprite = palmSprites[side < 0 ? 0 : 1];
        const height = sceneHeight * 0.36 * nearness;
        const width = height * sprite.width / sprite.height;
        const sway = REDUCED_MOTION ? 0 : Math.sin(lastFrame / 1000 * 0.9 + item + side) * 0.02;
        sceneContext.save();
        sceneContext.translate(x, y);
        sceneContext.rotate(sway);
        sceneContext.drawImage(sprite, -width / 2, -height, width, height);
        sceneContext.restore();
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
  crossing: 1.85,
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
    polygon(context, [cityPoint(x0, 0, CITY.crossing + 0.25), cityPoint(x1, 0, CITY.crossing + 0.25), cityPoint(x1, 0, CITY.crossing), cityPoint(x0, 0, CITY.crossing)], "rgba(255, 246, 250, .85)");
  }
}

// One building on one side of the street, from depth z0 to z1 and h tall: its front
// face towards the viewer, then the facade along the street, cel-shaded from a dark
// near end to a sunlit far end, with an outline, a cornice, pilasters, floors of
// windows under art deco eyebrows, balconies or air conditioners, shop windows under a
// striped awning, and sometimes a neon blade sign. What it records, its outline for
// what stands behind it and the details that come alive, carries its side and its
// order, so later checks know which buildings stand in front of which.
function paintCityBuilding(context, random, side, order, z0, z1, h) {
  const [lit, shade] = SCENE.facades[Math.floor(random() * SCENE.facades.length)];

  const frontInner = cityPoint(side * CITY.facade, 0, z0);
  const frontOuter = cityPoint(side * CITY.front, 0, z0);
  const frontTop = cityPoint(side * CITY.facade, h, z0)[1];
  const front = [frontInner, [frontInner[0], frontTop], [frontOuter[0], frontTop], frontOuter];
  polygon(context, front, shade, SCENE.outline);
  paintFrontDetails(context, random, side, order, z0, h, frontInner[0], frontOuter[0], frontTop);

  const face = facadeQuad(side, z0, z1, 0, h);
  const gradient = context.createLinearGradient(face[0][0], 0, face[3][0], 0);
  gradient.addColorStop(0, shade);
  gradient.addColorStop(1, lit);
  polygon(context, face, gradient, SCENE.outline);
  polygon(context, facadeQuad(side, z0, z1, h - 0.08, h), "rgba(255, 220, 235, .45)");
  polygon(context, [cityPoint(side * CITY.facade, h, z1), cityPoint(side * CITY.facade, h, z0)], null, "rgba(255, 186, 160, .7)");
  cityBuildings.push({
    side, order, z0, z1, h, front,
    shapes: [front, convexHull([...face, ...facadeQuad(side, z0, z1, 0, h, 0.15)])],
  });

  const length = z1 - z0;
  const columns = Math.max(2, Math.round(length / 0.3));
  const balconies = random() < 0.4;
  const inset = (amount) => side * (CITY.facade - amount);
  const along = (u) => Math.min(z1, Math.max(z0, u));

  for (let pillar = 0; pillar <= columns; pillar += columns) {
    const u = z0 + length * pillar / columns;
    polygon(context, facadeQuad(side, along(u - 0.03), along(u + 0.03), 0.95, h - 0.08), "rgba(255, 230, 240, .18)");
  }

  for (let floor = 1.15; floor < h - 0.35; floor += 0.42) {
    for (let column = 0; column < columns; column += 1) {
      const u0 = z0 + length * (column + 0.3) / columns;
      const u1 = z0 + length * (column + 0.7) / columns;
      const isLit = random() < 0.32;
      const quad = facadeQuad(side, u0, u1, floor, floor + 0.2);
      polygon(context, quad,
        isLit ? SCENE.windows[random() < 0.8 ? 0 : Math.floor(random() * SCENE.windows.length)] : "rgba(30, 12, 58, .85)");
      polygon(context, [cityPoint(side * CITY.facade, floor + 0.1, u0), cityPoint(side * CITY.facade, floor + 0.1, u1)], null, "rgba(20, 6, 36, .35)");
      if (!balconies) {
        const lip = floor + 0.215;
        polygon(context, [cityPoint(side * CITY.facade, lip, u0), cityPoint(side * CITY.facade, lip, u1), cityPoint(inset(0.035), lip, u1), cityPoint(inset(0.035), lip, u0)], shade, "rgba(20, 6, 36, .55)");
        polygon(context, [cityPoint(inset(0.035), lip, u0), cityPoint(inset(0.035), lip + 0.025, u0), cityPoint(inset(0.035), lip + 0.025, u1), cityPoint(inset(0.035), lip, u1)], "#fbe8f3", "rgba(20, 6, 36, .55)");
      }
      const airConditioner = !balconies && random() < 0.18;
      if (!balconies && !airConditioner && z0 < 3 && random() < 0.6) {
        cityLife.windows.push({ quad, box: boxOf(quad), z: (u0 + u1) / 2, side, order, phase: random() * 20000, period: 9000 + random() * 14000 });
      }
      if (airConditioner) paintAirConditioner(context, side, (u0 + u1) / 2, floor, inset);
    }
    if (balconies) paintBalcony(context, side, z0 + 0.05, z1 - 0.05, floor, lit, shade);
  }

  const shops = Math.max(1, Math.round(length / 0.7));
  for (let shop = 0; shop < shops; shop += 1) {
    const u0 = z0 + length * (shop + 0.15) / shops;
    const u1 = z0 + length * (shop + 0.85) / shops;
    const glass = facadeQuad(side, u0, u1, 0.08, 0.62);
    polygon(context, glass, random() < 0.7 ? "rgba(255, 214, 140, .85)" : "rgba(160, 240, 255, .7)", SCENE.outline);
    polygon(context, facadeQuad(side, u0 + (u1 - u0) * 0.1, u1 - (u1 - u0) * 0.1, 0.1, 0.24), "rgba(120, 50, 90, .45)");
    if (random() < 0.45) {
      const box = boxOf(facadeQuad(side, u0 + (u1 - u0) * 0.15, u1 - (u1 - u0) * 0.15, 0.3, 0.5));
      cityLife.openSigns.push({ box, z: (u0 + u1) / 2, side, order, phase: random() * 5000 });
    }
  }
  if (z0 < 2.2 && length > 0.7 && random() < 0.6) {
    for (let step = 0; step <= 16; step += 1) {
      const u = z0 + 0.08 + (length - 0.16) * step / 16;
      const [x, y] = cityPoint(side * CITY.facade, 1.02, u);
      cityLife.marquee.push({ x, y, step, box: [x - 3, y - 3, x + 3, y + 3], z: u, side, order });
    }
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
      x: Math.min(x1, x2), y: top, width: Math.abs(x2 - x1), height: bottom - top, z, side, order,
      word: CITY.words[Math.floor(random() * CITY.words.length)],
      color: random() < 0.5 ? SCENE.pink : SCENE.cyan,
      phase: random() * 10000,
    });
  }
}

// A small air conditioner under a window: a box hanging from the wall, seen from below
// as the camera is, so its underside, its face and the end towards the viewer show.
function paintAirConditioner(context, side, z, floor, inset) {
  const half = 0.035;
  const wall = side * CITY.facade;
  const out = inset(0.06);
  const bottom = floor - 0.12;
  const top = floor - 0.03;
  polygon(context, [cityPoint(wall, bottom, z - half), cityPoint(wall, bottom, z + half), cityPoint(out, bottom, z + half), cityPoint(out, bottom, z - half)], "#9a8aae", SCENE.outline);
  polygon(context, [cityPoint(out, bottom, z - half), cityPoint(out, top, z - half), cityPoint(out, top, z + half), cityPoint(out, bottom, z + half)], "#e6dcef", SCENE.outline);
  polygon(context, [cityPoint(wall, bottom, z - half), cityPoint(wall, top, z - half), cityPoint(out, top, z - half), cityPoint(out, bottom, z - half)], "#c8b8d8", SCENE.outline);
  context.strokeStyle = "rgba(60, 40, 90, .5)";
  context.lineWidth = 1;
  context.beginPath();
  for (const slat of [0.3, 0.5, 0.7]) {
    context.moveTo(...cityPoint(out, bottom + (top - bottom) * slat, z - half * 0.7));
    context.lineTo(...cityPoint(out, bottom + (top - bottom) * slat, z + half * 0.7));
  }
  context.stroke();
}

// A solid art deco balcony running along a floor: a slab, then a parapet wall set out
// from the facade with a bright coping and a pinstripe, and the end wall nearest the
// viewer joining it to the facade. The parapet hides the lower part of the windows
// behind it, as it would from the street; the far end wall faces away and is not seen.
function paintBalcony(context, side, z0, z1, floor, lit, shade) {
  const out = side * (CITY.facade - 0.12);
  const wall = side * CITY.facade;
  const bottom = floor - 0.05;
  const top = floor + 0.1;
  polygon(context, [cityPoint(wall, bottom, z0), cityPoint(wall, bottom, z1), cityPoint(out, bottom, z1), cityPoint(out, bottom, z0)], shade, SCENE.outline);
  polygon(context, [cityPoint(out, bottom, z0), cityPoint(out, top, z0), cityPoint(out, top, z1), cityPoint(out, bottom, z1)], "#f3e2f2", SCENE.outline);
  polygon(context, [cityPoint(out, top - 0.025, z0), cityPoint(out, top, z0), cityPoint(out, top, z1), cityPoint(out, top - 0.025, z1)], "#ffffff");
  polygon(context, [cityPoint(out, bottom + 0.04, z0), cityPoint(out, bottom + 0.055, z0), cityPoint(out, bottom + 0.055, z1), cityPoint(out, bottom + 0.04, z1)], lit);
  polygon(context, [cityPoint(wall, bottom, z0), cityPoint(wall, top, z0), cityPoint(out, top, z0), cityPoint(out, bottom, z0)], "#d7c3dc", SCENE.outline);
}

// What shows of a building's front, towards the viewer: its name in neon along the top,
// and sometimes a water tank on the roof or a flagpole whose flag waves.
const HOTEL_NAMES = ["THE PALMS", "CORAL", "OCEAN", "SUNSET", "PELICAN", "NEON", "VELA", "TIDES", "MARLIN", "BREEZE"];

function paintFrontDetails(context, random, side, order, z0, h, innerX, outerX, top) {
  const left = Math.min(innerX, outerX);
  const width = Math.abs(outerX - innerX);
  const unit = cityUnit(z0);
  if (width > 40) {
    const name = HOTEL_NAMES[Math.floor(random() * HOTEL_NAMES.length)];
    const size = Math.min(unit * 0.16, width / (name.length * 0.75));
    context.save();
    context.font = `700 ${size}px "Exo 2", sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "top";
    const color = random() < 0.5 ? SCENE.pink : SCENE.cyan;
    context.shadowColor = `rgba(${color}, .9)`;
    context.shadowBlur = size * 0.5;
    context.fillStyle = `rgb(${color})`;
    context.fillText(name, left + width / 2, top + unit * 0.1);
    context.restore();
  }
  if (random() < 0.5) {
    const tankX = left + width * (0.25 + random() * 0.5);
    const tankWidth = unit * 0.22;
    const tankHeight = unit * 0.26;
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(tankX - tankWidth * 0.4, top);
    context.lineTo(tankX - tankWidth * 0.3, top - tankHeight * 0.4);
    context.moveTo(tankX + tankWidth * 0.4, top);
    context.lineTo(tankX + tankWidth * 0.3, top - tankHeight * 0.4);
    context.stroke();
    polygon(context, [
      [tankX - tankWidth / 2, top - tankHeight * 0.4], [tankX + tankWidth / 2, top - tankHeight * 0.4],
      [tankX + tankWidth / 2, top - tankHeight], [tankX, top - tankHeight * 1.35], [tankX - tankWidth / 2, top - tankHeight],
    ], "#8a5a7a", SCENE.outline);
  } else if (random() < 0.6) {
    const poleX = left + width * (side < 0 ? 0.8 : 0.2);
    const poleHeight = unit * 0.5;
    context.strokeStyle = SCENE.outline;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(poleX, top);
    context.lineTo(poleX, top - poleHeight);
    context.stroke();
    const size = unit * 0.22;
    cityLife.flags.push({
      x: poleX, y: top - poleHeight, size, z: z0, side, order,
      box: [poleX, top - poleHeight - size * 0.15, poleX + size * 1.05, top - poleHeight + size * 0.75],
      color: ["#ff5fa8", "#22c8e0", "#ffb43d"][Math.floor(random() * 3)], phase: random() * 10,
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

// ---------- the city's depth order ----------

function boxOf(points) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function overlaps(a, b) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

// The outline of a building's facade together with what stands out from it: the hull
// of the facade and of the same quad set in by the depth of the balconies and awnings,
// which is the projection of that slab, since a box stays convex in perspective.
function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (const point of sorted.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function inside(polygonPoints, [x, y]) {
  let within = false;
  for (let index = 0, previous = polygonPoints.length - 1; index < polygonPoints.length; previous = index, index += 1) {
    const [xi, yi] = polygonPoints[index];
    const [xj, yj] = polygonPoints[previous];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) within = !within;
  }
  return within;
}

// The corners and the middle of a box: what is tested against a building's outline.
function samplePoints([x0, y0, x1, y1]) {
  return [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, (y0 + y1) / 2]];
}

// Paints a thing that stands z ahead on one side of the street (both sides for a string
// of lights) and erases what of it is behind a nearer building: the building's front
// face, and its facade up to the depth of the thing. Done on a scratch canvas the size
// of the thing, so only its own pixels are touched.
function paintBehindBuildings(context, item, keep = false) {
  const [x0, y0, x1, y1] = item.box.map((value, index) => (index < 2 ? Math.floor(value) - 2 : Math.ceil(value) + 2));
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const scratch = document.createElement("canvas");
  scratch.width = width;
  scratch.height = height;
  const scratchContext = scratch.getContext("2d");
  scratchContext.translate(-x0, -y0);
  item.draw(scratchContext);
  scratchContext.globalCompositeOperation = "destination-out";
  eraseNearerBuildings(scratchContext, item);
  if (context) context.drawImage(scratch, x0, y0);
  if (keep) item.bitmap = { canvas: scratch, x: x0, y: y0 };
}

function eraseNearerBuildings(context, item) {
  for (const building of cityBuildings) {
    if (building.z0 >= item.z || (item.side && building.side !== item.side)) continue;
    polygon(context, building.front, "#000");
    polygon(context, facadeQuad(building.side, building.z0, Math.min(building.z1, item.z), 0, building.h), "#000");
  }
}

// A palm on the sidewalk sways every frame. Its scratch canvas has room for the sway,
// a mask erases what of it is behind nearer buildings, and the nearer things it
// overlaps are drawn again on top from their bitmaps, so it stays in its place in depth.
function prepareSwayingPalm(palm) {
  const margin = 14;
  const [bx0, by0, bx1, by1] = palm.box;
  const x0 = Math.floor(bx0) - margin;
  const y0 = Math.floor(by0) - margin;
  const width = Math.ceil(bx1 - bx0) + margin * 2;
  const height = Math.ceil(by1 - by0) + margin * 2;
  const scratch = document.createElement("canvas");
  scratch.width = width;
  scratch.height = height;
  const mask = document.createElement("canvas");
  mask.width = width;
  mask.height = height;
  const maskContext = mask.getContext("2d");
  maskContext.translate(-x0, -y0);
  eraseNearerBuildings(maskContext, palm);
  const reach = [x0, y0, x0 + width, y0 + height];
  palm.swaying = {
    scratch, mask, x: x0, y: y0,
    nearer: cityFront.filter((item) => item !== palm && item.z < palm.z && item.bitmap && overlaps(item.box, reach)),
  };
}

function drawSwayingPalms(time) {
  const seconds = REDUCED_MOTION ? 0 : time / 1000;
  for (const palm of cityFront) {
    if (!palm.swaying) continue;
    const { scratch, mask, x, y, nearer } = palm.swaying;
    const context = scratch.getContext("2d");
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, scratch.width, scratch.height);
    context.translate(palm.base[0] - x, palm.base[1] - y);
    context.rotate(Math.sin(seconds * 0.8 + palm.phase) * 0.014 + Math.sin(seconds * 2.1 + palm.phase) * 0.004);
    context.translate(-palm.base[0] + x, -palm.base[1] + y);
    context.translate(-x, -y);
    palm.draw(context);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = "destination-out";
    context.drawImage(mask, 0, 0);
    context.globalCompositeOperation = "source-over";
    sceneContext.drawImage(scratch, x, y);
    for (const item of nearer) sceneContext.drawImage(item.bitmap.canvas, item.bitmap.x, item.bitmap.y);
  }
}

// Whether something drawn every frame would be hidden at that place: by a nearer
// thing on the sidewalk, or by a nearer building on its side, the facade together with
// what stands out from it (balconies, awnings, signs). Hidden details are not animated.
function hiddenInCity(box, z, side = 0, order = -1) {
  if (cityFront.some((item) => item.occluder && item.z < z && (item.covers || [item.box]).some((cover) => overlaps(cover, box)))) return true;
  const points = samplePoints(box);
  return cityBuildings.some((building) => building.z0 < z && (!side || building.side === side)
    && building.order !== order && (order < 0 || building.order > order)
    && building.shapes.some((shape) => points.some((point) => inside(shape, point))));
}

// ---------- the city's sidewalks ----------

function cityUnit(z) {
  return (sceneHeight - horizonY) / z;
}

function cafeTable(context, x, y, unit) {
  const [first, second] = [["#ff5fa8", "#fff1f6"], ["#22c8e0", "#fff1f6"], ["#ffb43d", "#fff1f6"]][Math.abs(Math.floor(x / 7)) % 3];
  context.strokeStyle = SCENE.outline;
  context.lineWidth = Math.max(1, unit * 0.012);
  for (const offset of [-0.22, 0.22]) {
    polygon(context, [[x + unit * offset - unit * 0.06, y], [x + unit * offset - unit * 0.06, y - unit * 0.3], [x + unit * offset + unit * 0.06, y - unit * 0.3], [x + unit * offset + unit * 0.06, y]], null, SCENE.outline);
    polygon(context, [[x + unit * offset - unit * 0.07, y - unit * 0.17], [x + unit * offset + unit * 0.07, y - unit * 0.17], [x + unit * offset + unit * 0.07, y - unit * 0.2], [x + unit * offset - unit * 0.07, y - unit * 0.2]], "#fff1f6", SCENE.outline);
  }
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x, y - unit * 0.95);
  context.stroke();
  polygon(context, [[x - unit * 0.14, y - unit * 0.28], [x + unit * 0.14, y - unit * 0.28], [x + unit * 0.14, y - unit * 0.32], [x - unit * 0.14, y - unit * 0.32]], "#fff1f6", SCENE.outline);
  for (let slice = 0; slice < 6; slice += 1) {
    context.beginPath();
    context.moveTo(x, y - unit * 1.05);
    context.arc(x, y - unit * 0.8, unit * 0.36, Math.PI + (Math.PI * slice) / 6, Math.PI + (Math.PI * (slice + 1)) / 6);
    context.closePath();
    context.fillStyle = slice % 2 ? second : first;
    context.fill();
    context.stroke();
  }
}

function planter(context, x, y, unit) {
  polygon(context, [[x - unit * 0.14, y], [x - unit * 0.17, y - unit * 0.22], [x + unit * 0.17, y - unit * 0.22], [x + unit * 0.14, y]], "#d86a8e", SCENE.outline);
  context.fillStyle = "#1f5a52";
  context.strokeStyle = SCENE.outline;
  context.lineWidth = Math.max(1, unit * 0.01);
  context.beginPath();
  context.arc(x, y - unit * 0.34, unit * 0.18, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  for (const [dx, dy, color] of [[-0.08, -0.4, "#ff5fa8"], [0.07, -0.44, "#ffd65a"], [0.02, -0.3, "#ff8fd0"], [-0.05, -0.28, "#ffd65a"]]) {
    context.fillStyle = color;
    context.beginPath();
    context.arc(x + unit * dx, y + unit * dy, Math.max(1.2, unit * 0.03), 0, Math.PI * 2);
    context.fill();
  }
}

function bench(context, x, y, unit) {
  polygon(context, [[x - unit * 0.32, y - unit * 0.2], [x + unit * 0.32, y - unit * 0.2], [x + unit * 0.32, y - unit * 0.25], [x - unit * 0.32, y - unit * 0.25]], "#c8875a", SCENE.outline);
  polygon(context, [[x - unit * 0.32, y - unit * 0.32], [x + unit * 0.32, y - unit * 0.32], [x + unit * 0.32, y - unit * 0.4], [x - unit * 0.32, y - unit * 0.4]], "#c8875a", SCENE.outline);
  context.strokeStyle = SCENE.outline;
  context.lineWidth = Math.max(1, unit * 0.02);
  context.beginPath();
  for (const leg of [-0.27, 0.27]) {
    context.moveTo(x + unit * leg, y);
    context.lineTo(x + unit * leg, y - unit * 0.4);
  }
  context.stroke();
}

function hydrant(context, x, y, unit) {
  polygon(context, [[x - unit * 0.06, y], [x - unit * 0.06, y - unit * 0.26], [x + unit * 0.06, y - unit * 0.26], [x + unit * 0.06, y]], "#ff4a5c", SCENE.outline);
  context.fillStyle = "#ff4a5c";
  context.beginPath();
  context.arc(x, y - unit * 0.26, unit * 0.06, Math.PI, 0);
  context.fill();
  context.stroke();
  polygon(context, [[x - unit * 0.1, y - unit * 0.17], [x + unit * 0.1, y - unit * 0.17], [x + unit * 0.1, y - unit * 0.13], [x - unit * 0.1, y - unit * 0.13]], "#ff4a5c", SCENE.outline);
}

function trashCan(context, x, y, unit) {
  polygon(context, [[x - unit * 0.1, y], [x - unit * 0.12, y - unit * 0.4], [x + unit * 0.12, y - unit * 0.4], [x + unit * 0.1, y]], "#22a8b8", SCENE.outline);
  polygon(context, [[x - unit * 0.13, y - unit * 0.4], [x + unit * 0.13, y - unit * 0.4], [x + unit * 0.11, y - unit * 0.45], [x - unit * 0.11, y - unit * 0.45]], "#1a7f8c", SCENE.outline);
}

function newsBox(context, x, y, unit) {
  polygon(context, [[x - unit * 0.1, y], [x - unit * 0.1, y - unit * 0.42], [x + unit * 0.1, y - unit * 0.42], [x + unit * 0.1, y]], "#5a6ad8", SCENE.outline);
  polygon(context, [[x - unit * 0.07, y - unit * 0.36], [x + unit * 0.07, y - unit * 0.36], [x + unit * 0.07, y - unit * 0.24], [x - unit * 0.07, y - unit * 0.24]], "#fff1f6", SCENE.outline);
}

function parkingMeter(context, x, y, unit) {
  context.strokeStyle = SCENE.outline;
  context.lineWidth = Math.max(1.2, unit * 0.025);
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x, y - unit * 0.5);
  context.stroke();
  polygon(context, [[x - unit * 0.06, y - unit * 0.5], [x + unit * 0.06, y - unit * 0.5], [x + unit * 0.06, y - unit * 0.66], [x - unit * 0.06, y - unit * 0.66]], "#b8c0d8", SCENE.outline);
}

// The size of each prop in units of its depth, for its box.
const PROP_SIZES = new Map([
  [cafeTable, [0.42, 1.1]], [planter, [0.2, 0.55]], [bench, [0.36, 0.42]], [hydrant, [0.12, 0.33]],
  [trashCan, [0.14, 0.47]], [newsBox, [0.12, 0.44]], [parkingMeter, [0.08, 0.68]],
]);

function lampItem(side, z) {
  const [x, y] = cityPoint(side * CITY.walk, 0, z);
  const [, headY] = cityPoint(side * CITY.walk, 1.7, z);
  const armX = cityPoint(side * (CITY.walk - 0.18), 1.7, z)[0];
  const glow = (y - headY) * 0.7;
  return {
    z, side, occluder: true,
    box: [Math.min(x, armX) - glow / 2, headY - glow / 2, Math.max(x, armX) + glow / 2, y + 2],
    covers: [[x - 5, headY - 8, x + 5, y], [Math.min(x, armX) - 12, headY - 12, Math.max(x, armX) + 12, headY + 10]],
    footprint: [x - 4, y - (y - headY) * 0.4, x + 4, y],
    draw: (context) => paintCityLamp(context, side, z),
  };
}

// The square bed a palm is planted in: a pale curb, dark soil, a little grass and a
// few flowers, flat on the sidewalk around the trunk.
function treePitItem(side, z) {
  const x = side * CITY.walk;
  const corners = (half) => [cityPoint(x - half, 0, z - half), cityPoint(x + half, 0, z - half), cityPoint(x + half, 0, z + half), cityPoint(x - half, 0, z + half)];
  const outer = corners(0.16);
  const inner = corners(0.125);
  const random = seeded(Math.round(z * 1000) + (side > 0 ? 7 : 3));
  const unit = cityUnit(z);
  return {
    z: z + 0.001, side, occluder: false,
    box: boxOf(outer).map((value, index) => value + (index < 2 ? -unit * 0.05 : unit * 0.05)),
    footprint: boxOf(outer),
    draw: (context) => {
      polygon(context, outer, "#f1d4e2", SCENE.outline);
      polygon(context, inner, "#3a1f34", "rgba(20, 6, 36, .6)");
      context.lineCap = "round";
      for (let tuft = 0; tuft < 14; tuft += 1) {
        const [tx, ty] = cityPoint(x + (random() * 2 - 1) * 0.11, 0, z + (random() * 2 - 1) * 0.11);
        const size = unit * (0.02 + random() * 0.02);
        context.strokeStyle = random() < 0.6 ? "#3f9a7a" : "#2c6e5c";
        context.lineWidth = Math.max(1, unit * 0.006);
        context.beginPath();
        context.moveTo(tx - size * 0.5, ty - size);
        context.lineTo(tx, ty);
        context.lineTo(tx + size * 0.4, ty - size * 1.1);
        context.stroke();
      }
      for (let flower = 0; flower < 5; flower += 1) {
        const [fx, fy] = cityPoint(x + (random() * 2 - 1) * 0.1, 0, z + (random() * 2 - 1) * 0.1);
        context.fillStyle = ["#ff5fa8", "#ffd65a", "#ff8fd0"][flower % 3];
        context.beginPath();
        context.arc(fx, fy - unit * 0.015, Math.max(1.2, unit * 0.009), 0, Math.PI * 2);
        context.fill();
      }
    },
  };
}

function palmItem(side, z) {
  const sprite = palmSprites[side < 0 ? 1 : 0];
  const [x, y] = cityPoint(side * CITY.walk, 0, z);
  const height = y - cityPoint(side * CITY.walk, 2.5, z)[1];
  const width = height * sprite.width / sprite.height;
  return {
    z, side, occluder: true, palm: true, base: [x, y], phase: z * 2.3 + side,
    box: [x - width / 2, y - height, x + width / 2, y],
    covers: [[x - width * 0.07, y - height * 0.7, x + width * 0.13, y], [x - width * 0.45, y - height, x + width * 0.45, y - height * 0.45]],
    footprint: [x - width * 0.06, y - height * 0.5, x + width * 0.06, y],
    draw: (context) => context.drawImage(sprite, x - width / 2, y - height, width, height),
  };
}

function signItem(sign) {
  return {
    z: sign.z, side: sign.side, occluder: true, sign,
    box: [sign.x - sign.width * 0.6, sign.y - sign.width * 0.6, sign.x + sign.width * 1.6, sign.y + sign.height + sign.width * 0.6],
    draw: (context) => paintNeonSign(context, sign, false),
  };
}

// A pole with a traffic light hanging over the street from an arm, on one corner of
// the crosswalk; the right one carries the street's name. Which lamp is lit is drawn
// every frame.
function trafficLightItem(side, z) {
  const [x, y] = cityPoint(side * 0.92, 0, z);
  const unit = cityUnit(z);
  const top = y - unit * 1.9;
  const boxX = x - side * unit * 0.45;
  cityLife.lights.push({ x: boxX, top, unit, z, side });
  return {
    z, side, occluder: true,
    box: [Math.min(x, boxX) - unit * 0.4, top - unit * 0.25, Math.max(x, boxX) + unit * 0.4, y + 2],
    footprint: [x - unit * 0.05, y - unit * 0.6, x + unit * 0.05, y],
    draw: (context) => {
      context.strokeStyle = SCENE.outline;
      context.lineWidth = Math.max(2, unit * 0.04);
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x, top);
      context.lineTo(boxX, top);
      context.stroke();
      polygon(context, [[boxX - unit * 0.09, top], [boxX + unit * 0.09, top], [boxX + unit * 0.09, top + unit * 0.5], [boxX - unit * 0.09, top + unit * 0.5]], "#2a1a3a", SCENE.outline);
      ["255, 70, 90", "255, 200, 70", "80, 255, 160"].forEach((color, index) => {
        context.fillStyle = `rgba(${color}, .2)`;
        context.beginPath();
        context.arc(boxX, top + unit * (0.09 + index * 0.16), unit * 0.05, 0, Math.PI * 2);
        context.fill();
      });
      if (side > 0) {
        const plateX = x - unit * 0.02;
        const plateY = top + unit * 0.12;
        polygon(context, [[plateX, plateY], [plateX + unit * 0.42, plateY], [plateX + unit * 0.42, plateY + unit * 0.12], [plateX, plateY + unit * 0.12]], "#1f7a4a", "#fff1f6");
        context.save();
        context.font = `700 ${unit * 0.08}px "Exo 2", sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillStyle = "#fff1f6";
        context.fillText("OCEAN DR", plateX + unit * 0.21, plateY + unit * 0.06);
        context.restore();
      }
    },
  };
}

// A signpost on the curb: the speed limit, or a one-way arrow.
function signpostItem(side, z, kind) {
  const [x, y] = cityPoint(side * 0.9, 0, z);
  const unit = cityUnit(z);
  const top = y - unit * 1.1;
  const plateWidth = kind === "speed" ? unit * 0.26 : unit * 0.42;
  const plateHeight = kind === "speed" ? unit * 0.32 : unit * 0.14;
  return {
    z, side, occluder: true,
    box: [x - plateWidth / 2 - 2, top - 2, x + plateWidth / 2 + 2, y + 2],
    footprint: [x - plateWidth / 2, top, x + plateWidth / 2, y],
    draw: (context) => {
      context.strokeStyle = SCENE.outline;
      context.lineWidth = Math.max(1.5, unit * 0.025);
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x, top + plateHeight);
      context.stroke();
      context.save();
      context.textAlign = "center";
      context.textBaseline = "middle";
      if (kind === "speed") {
        polygon(context, [[x - plateWidth / 2, top], [x + plateWidth / 2, top], [x + plateWidth / 2, top + plateHeight], [x - plateWidth / 2, top + plateHeight]], "#fff6fa", SCENE.outline);
        context.fillStyle = "#1a0830";
        context.font = `700 ${unit * 0.045}px "Exo 2", sans-serif`;
        context.fillText("SPEED", x, top + plateHeight * 0.17);
        context.fillText("LIMIT", x, top + plateHeight * 0.33);
        context.font = `700 ${unit * 0.13}px "Exo 2", sans-serif`;
        context.fillText("25", x, top + plateHeight * 0.68);
      } else {
        polygon(context, [[x - plateWidth / 2, top], [x + plateWidth / 2, top], [x + plateWidth / 2, top + plateHeight], [x - plateWidth / 2, top + plateHeight]], "#1a0830", "#fff6fa");
        const midY = top + plateHeight / 2;
        polygon(context, [
          [x - plateWidth * 0.42, midY - plateHeight * 0.14], [x + plateWidth * 0.2, midY - plateHeight * 0.14],
          [x + plateWidth * 0.2, midY - plateHeight * 0.3], [x + plateWidth * 0.44, midY],
          [x + plateWidth * 0.2, midY + plateHeight * 0.3], [x + plateWidth * 0.2, midY + plateHeight * 0.14],
          [x - plateWidth * 0.42, midY + plateHeight * 0.14],
        ], "#fff6fa");
        context.fillStyle = "#1a0830";
        context.font = `700 ${plateHeight * 0.26}px "Exo 2", sans-serif`;
        context.fillText("ONE WAY", x - plateWidth * 0.08, midY + 1);
      }
      context.restore();
    },
  };
}

// Strings of bulbs across the street, hung from the facades. The wire and the bulbs
// at rest are painted; the twinkle is drawn every frame where nothing hides a bulb.
function stringItem(z, h, sag) {
  const points = [];
  const count = 26;
  for (let bulb = 0; bulb <= count; bulb += 1) {
    const along = bulb / count;
    const x = (along * 2 - 1) * CITY.facade;
    const [screenX, screenY] = cityPoint(x, h - sag * (1 - Math.pow(along * 2 - 1, 2)), z);
    points.push({ x: screenX, y: screenY, size: Math.max(1.5, cityUnit(z) * 0.025), phase: bulb * 0.9 + z * 3, color: ["255, 210, 110", "255, 120, 190", "120, 230, 255"][bulb % 3] });
  }
  cityLife.strings.push({ z, points });
  return {
    z, side: 0, occluder: false,
    box: boxOf(points.map(({ x, y }) => [x, y])).map((value, index) => value + (index < 2 ? -6 : 6)),
    draw: (context) => {
      context.strokeStyle = "rgba(20, 6, 36, .7)";
      context.lineWidth = 1;
      context.beginPath();
      points.forEach(({ x, y }, index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.stroke();
      for (const point of points) {
        context.fillStyle = `rgba(${point.color}, .55)`;
        context.beginPath();
        context.arc(point.x, point.y, point.size, 0, Math.PI * 2);
        context.fill();
      }
    },
  };
}

// Rain left puddles on the asphalt; the neon in them is drawn shimmering each frame.
function paintPuddles(context) {
  const random = seeded(1357);
  for (let puddle = 0; puddle < 5; puddle += 1) {
    const z = 1.02 + random() * 1.6;
    if (z > 1.65 && z < 2.1) continue;
    const [x, y] = cityPoint((random() * 2 - 1) * 0.6, 0, z);
    const width = cityUnit(z) * (0.25 + random() * 0.3);
    context.fillStyle = "rgba(60, 40, 110, .55)";
    context.beginPath();
    context.ellipse(x, y, width, width * 0.16, 0, 0, Math.PI * 2);
    context.fill();
    cityLife.puddles.push({ x, y, width, z, box: [x - width, y - width * 0.2, x + width, y + width * 0.2], phase: random() * 10 });
  }
}

// A car parked by the curb, drawn as a box in the street's perspective. From the
// middle of the street and above, its inner side, its end towards the viewer and its
// top show: on the right the cars face away, so their tail lights show; on the left
// they face the viewer. A hardtop has a glass cabin; a convertible shows its seats.
function parkedCarItem(side, z0, length, color, convertible) {
  const inner = side * 0.43;
  const outer = side * 0.73;
  const z1 = z0 + length;
  const unit = cityUnit(z0);
  const facesAway = side > 0;
  const darker = shadeColor(color, -0.22);
  const lighter = shadeColor(color, 0.18);
  const P = (x, h, z) => cityPoint(x, h, z);
  const cabin0 = z0 + length * (facesAway ? 0.3 : 0.25);
  const cabin1 = z0 + length * (facesAway ? 0.68 : 0.62);
  const cabinIn = inner + side * 0.035;
  const cabinOut = outer - side * 0.035;
  const points = [P(inner - side * 0.03, 0, z0), P(outer, 0.42, z0), P(inner - side * 0.03, 0, z1), P(outer, 0.42, z1), P(outer + side * 0.03, 0, z0)];

  const wheel = (z) => {
    const ring = [];
    for (let step = 0; step < 14; step += 1) {
      const angle = (Math.PI * 2 * step) / 14;
      ring.push(P(inner, 0.075 + Math.sin(angle) * 0.075, z + Math.cos(angle) * 0.075));
    }
    return ring;
  };

  return {
    z: z0, side, occluder: true, car: true,
    box: boxOf(points),
    footprint: boxOf(points),
    draw: (context) => {
      polygon(context, [P(inner - side * 0.03, 0, z0 - 0.04), P(outer + side * 0.03, 0, z0 - 0.04), P(outer + side * 0.03, 0, z1 + 0.04), P(inner - side * 0.03, 0, z1 + 0.04)], "rgba(10, 4, 20, .45)");

      polygon(context, [P(inner, 0.06, z0), P(inner, 0.27, z0), P(inner, 0.27, z1), P(inner, 0.06, z1)], darker, SCENE.outline);
      polygon(context, [P(inner, 0.18, z0), P(inner, 0.195, z0), P(inner, 0.195, z1), P(inner, 0.18, z1)], "#f4eef8");
      polygon(context, [P(inner, 0.08, (z0 + z1) / 2), P(inner, 0.26, (z0 + z1) / 2)], null, "rgba(20, 6, 36, .55)");
      for (const z of [z0 + length * 0.2, z1 - length * 0.2]) {
        polygon(context, wheel(z), "#1a0f24", SCENE.outline);
        const hub = wheel(z).map(([x, y], index, ring) => [
          (x + ring[(index + 7) % 14][0]) / 2 + (x - ring[(index + 7) % 14][0]) * 0.22,
          (y + ring[(index + 7) % 14][1]) / 2 + (y - ring[(index + 7) % 14][1]) * 0.22,
        ]);
        polygon(context, hub, "#cfd3e6");
      }

      const endZ = z0;
      polygon(context, [P(inner, 0.06, endZ), P(inner, 0.27, endZ), P(outer, 0.27, endZ), P(outer, 0.06, endZ)], color, SCENE.outline);
      polygon(context, [P(inner, 0.06, endZ), P(inner, 0.09, endZ), P(outer, 0.09, endZ), P(outer, 0.06, endZ)], "#e8e6f2", SCENE.outline);
      for (const [from, to] of [[0, 0.06], [0.94, 1]]) {
        const a = inner + (outer - inner) * from;
        const b = inner + (outer - inner) * to;
        polygon(context, [P(a, 0, endZ + 0.02), P(a, 0.07, endZ + 0.02), P(b, 0.07, endZ + 0.02), P(b, 0, endZ + 0.02)], "#1a0f24");
      }
      const lamp = (from, to, fill) => {
        const a = inner + (outer - inner) * from;
        const b = inner + (outer - inner) * to;
        polygon(context, [P(a, 0.17, endZ), P(a, 0.22, endZ), P(b, 0.22, endZ), P(b, 0.17, endZ)], fill, SCENE.outline);
      };
      if (facesAway) {
        lamp(0.06, 0.3, "#ff3355");
        lamp(0.7, 0.94, "#ff3355");
        lamp(0.4, 0.6, "#fff1f6");
      } else {
        lamp(0.06, 0.26, "#fff6d0");
        lamp(0.74, 0.94, "#fff6d0");
        lamp(0.34, 0.66, "#2a1240");
      }

      polygon(context, [P(inner, 0.27, z0), P(outer, 0.27, z0), P(outer, 0.27, z1), P(inner, 0.27, z1)], lighter, SCENE.outline);

      if (convertible) {
        polygon(context, [P(cabinIn, 0.27, cabin0), P(cabinOut, 0.27, cabin0), P(cabinOut, 0.27, cabin1), P(cabinIn, 0.27, cabin1)], "#2a1240", SCENE.outline);
        for (const seat of [0.28, 0.72]) {
          const a = cabinIn + (cabinOut - cabinIn) * (seat - 0.18);
          const b = cabinIn + (cabinOut - cabinIn) * (seat + 0.18);
          const back = facesAway ? cabin0 + 0.04 : cabin1 - 0.04;
          polygon(context, [P(a, 0.27, back), P(a, 0.36, back), P(b, 0.36, back), P(b, 0.27, back)], "#fff1f6", SCENE.outline);
        }
        const screenZ = facesAway ? cabin1 : cabin0;
        polygon(context, [P(cabinIn, 0.27, screenZ), P(cabinIn, 0.37, screenZ + (facesAway ? -0.03 : 0.03)), P(cabinOut, 0.37, screenZ + (facesAway ? -0.03 : 0.03)), P(cabinOut, 0.27, screenZ)], "rgba(140, 220, 255, .45)", SCENE.outline);
      } else {
        const near = facesAway ? cabin0 : cabin0;
        const roof0 = cabin0 + 0.05;
        const roof1 = cabin1 - 0.05;
        polygon(context, [P(cabinIn, 0.27, near), P(cabinIn, 0.41, roof0), P(cabinIn, 0.41, roof1), P(cabinIn, 0.27, cabin1)], "#2b2050", SCENE.outline);
        polygon(context, [P(cabinIn, 0.27, near), P(cabinOut, 0.27, near), P(cabinOut, 0.41, roof0), P(cabinIn, 0.41, roof0)], "#2b2050", SCENE.outline);
        context.strokeStyle = "rgba(255, 190, 215, .55)";
        context.lineWidth = Math.max(1, unit * 0.006);
        context.beginPath();
        context.moveTo(...P(cabinIn + side * 0.05, 0.29, near + 0.005));
        context.lineTo(...P(cabinIn + side * 0.1, 0.39, roof0 - 0.005));
        context.moveTo(...P(cabinIn + side * 0.09, 0.29, near + 0.005));
        context.lineTo(...P(cabinIn + side * 0.12, 0.35, near + 0.03));
        context.stroke();
        polygon(context, [P(cabinIn, 0.41, roof0), P(cabinOut, 0.41, roof0), P(cabinOut, 0.41, roof1), P(cabinIn, 0.41, roof1)], color, SCENE.outline);
      }
    },
  };
}

function shadeColor(hex, amount) {
  const value = parseInt(hex.slice(1), 16);
  const channel = (shift) => {
    const base = (value >> shift) & 255;
    const target = amount < 0 ? 0 : 255;
    return Math.round(base + (target - base) * Math.abs(amount));
  };
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

// Everything on the sidewalks, sorted far to near and painted in that order, each with
// what is behind a nearer building cut away. Lamps and palms take turns along the curb,
// the traffic lights stand at the crosswalk, two signposts by the curb, and props fill
// the gaps where they touch nothing already placed.
function paintSidewalks(context) {
  cityFront = neonSigns.map(signItem);
  for (let index = 0; index < 8; index += 1) {
    const z = CITY.end - 0.35 - index * 0.45;
    if (z < 0.7) break;
    for (const side of [-1, 1]) {
      if (index % 2) cityFront.push(lampItem(side, z));
      else cityFront.push(treePitItem(side, z), palmItem(side, z));
    }
  }
  cityFront.push(trafficLightItem(1, CITY.crossing + 0.32), trafficLightItem(-1, CITY.crossing + 0.32));
  cityFront.push(signpostItem(-1, 1.55, "speed"), signpostItem(1, 1.5, "oneway"));
  for (const [z, h, sag] of [[1.25, 2.5, 0.25], [1.75, 2.85, 0.25], [2.4, 3.2, 0.22]]) cityFront.push(stringItem(z, h, sag));
  cityFront.push(
    parkedCarItem(1, 0.86, 0.5, "#ff5fa8", false),
    parkedCarItem(1, 2.42, 0.5, "#6fe0c8", true),
    parkedCarItem(-1, 1.3, 0.5, "#b08ae0", false),
    parkedCarItem(-1, 2.5, 0.5, "#ffb48a", false),
  );

  const random = seeded(2468);
  for (const side of [-1, 1]) {
    for (let z = 3.2; z > 0.95; z -= 0.2 + random() * 0.15) {
      const shopSide = random() < 0.55;
      const kind = shopSide
        ? [cafeTable, cafeTable, planter, bench][Math.floor(random() * 4)]
        : [hydrant, trashCan, newsBox, parkingMeter][Math.floor(random() * 4)];
      const [x, y] = cityPoint(side * (shopSide ? 1.3 : 0.86), 0, z);
      const unit = cityUnit(z) * 0.62;
      const [width, height] = PROP_SIZES.get(kind);
      const box = [x - unit * width - 2, y - unit * height - 2, x + unit * width + 2, y + 2];
      const blocked = cityFront.some((item) => item.footprint && overlaps(item.footprint, box));
      if (blocked) continue;
      cityFront.push({ z, side, occluder: true, prop: true, box, footprint: box, draw: (target) => kind(target, x, y, unit) });
    }
  }

  cityFront.sort((a, b) => b.z - a.z);
  for (const item of cityFront) paintBehindBuildings(item.palm ? null : context, item, !item.palm);
  for (const item of cityFront) if (item.palm) prepareSwayingPalm(item);
}

function paintCity(context) {
  neonSigns = [];
  cityBuildings = [];
  cityFront = [];
  cityLife = { windows: [], flags: [], openSigns: [], marquee: [], strings: [], puddles: [], lights: [] };
  paintBeach(context);
  paintStreet(context);
  paintPuddles(context);
  const random = seeded(1986);
  let order = 0;
  for (const side of [-1, 1]) {
    const blocks = [];
    let z = CITY.near;
    while (z < CITY.end - 0.3) {
      const length = 0.55 + random() * 0.9;
      blocks.push([z, Math.min(CITY.end - 0.2, z + length), 2.2 + random() * 2.6]);
      z += length;
    }
    for (const [z0, z1, h] of blocks.reverse()) {
      paintCityBuilding(context, random, side, order, z0, z1, h);
      order += 1;
    }
  }
  paintSidewalks(context);

  const shown = (item) => !hiddenInCity(item.box, item.z, item.side, item.order);
  cityLife.windows = cityLife.windows.filter(shown);
  cityLife.openSigns = cityLife.openSigns.filter(shown);
  cityLife.marquee = cityLife.marquee.filter(shown);
  cityLife.flags = cityLife.flags.filter(shown);
  cityLife.puddles = cityLife.puddles.filter((puddle) => !hiddenInCity(puddle.box, puddle.z));
  cityLife.lights = cityLife.lights.filter((light) => !hiddenInCity(
    [light.x - light.unit * 0.1, light.top, light.x + light.unit * 0.1, light.top + light.unit * 0.5], light.z - 0.01, light.side));
  for (const string of cityLife.strings) {
    string.points = string.points.filter((point) => !hiddenInCity([point.x - point.size, point.y - point.size, point.x + point.size, point.y + point.size], string.z));
  }
  cityLife.signs = neonSigns.filter((sign) => !hiddenInCity([sign.x, sign.y, sign.x + sign.width, sign.y + sign.height], sign.z - 0.001, sign.side, sign.order));
}

function drawCityLife(time) {
  const seconds = REDUCED_MOTION ? 0 : time / 1000;

  for (const window of cityLife.windows) {
    const cycle = (time + window.phase) % window.period;
    if (REDUCED_MOTION || cycle > window.period * 0.35) continue;
    sceneContext.beginPath();
    window.quad.forEach(([x, y], index) => (index ? sceneContext.lineTo(x, y) : sceneContext.moveTo(x, y)));
    sceneContext.closePath();
    sceneContext.fillStyle = "rgba(255, 224, 138, .9)";
    sceneContext.fill();
  }

  for (const sign of cityLife.openSigns) {
    if (!REDUCED_MOTION && Math.floor((time + sign.phase) / 700) % 4 === 3) continue;
    const [x0, y0, x1, y1] = sign.box;
    const size = Math.min(y1 - y0, (x1 - x0) / 2.6);
    if (size < 5) continue;
    sceneContext.save();
    sceneContext.font = `700 ${size}px "Exo 2", sans-serif`;
    sceneContext.textAlign = "center";
    sceneContext.textBaseline = "middle";
    sceneContext.shadowColor = "rgba(255, 63, 164, .9)";
    sceneContext.shadowBlur = size * 0.6;
    sceneContext.fillStyle = "#ff7ac0";
    sceneContext.fillText("OPEN", (x0 + x1) / 2, (y0 + y1) / 2);
    sceneContext.restore();
  }

  const lead = Math.floor(seconds * 8);
  for (const bulb of cityLife.marquee) {
    const on = (bulb.step + lead) % 3 === 0;
    sceneContext.fillStyle = on ? "#fff3b0" : "rgba(255, 200, 120, .35)";
    sceneContext.beginPath();
    sceneContext.arc(bulb.x, bulb.y, on ? 3 : 2.2, 0, Math.PI * 2);
    sceneContext.fill();
  }

  for (const string of cityLife.strings) {
    for (const point of string.points) {
      const glow = 0.5 + 0.5 * Math.sin(seconds * 2.2 + point.phase);
      sceneContext.fillStyle = `rgba(${point.color}, ${glow})`;
      sceneContext.beginPath();
      sceneContext.arc(point.x, point.y, point.size, 0, Math.PI * 2);
      sceneContext.fill();
    }
  }

  for (const flag of cityLife.flags) {
    sceneContext.fillStyle = flag.color;
    sceneContext.beginPath();
    sceneContext.moveTo(flag.x, flag.y);
    for (let step = 1; step <= 6; step += 1) {
      const along = step / 6;
      sceneContext.lineTo(flag.x + flag.size * along, flag.y + Math.sin(seconds * 4 + flag.phase - along * 3) * flag.size * 0.08 * along);
    }
    for (let step = 6; step >= 0; step -= 1) {
      const along = step / 6;
      sceneContext.lineTo(flag.x + flag.size * along, flag.y + flag.size * 0.55 + Math.sin(seconds * 4 + flag.phase - along * 3) * flag.size * 0.08 * along);
    }
    sceneContext.closePath();
    sceneContext.fill();
  }

  for (const puddle of cityLife.puddles) {
    for (let line = 0; line < 3; line += 1) {
      const shimmer = 0.3 + 0.4 * Math.abs(Math.sin(seconds * 1.8 + puddle.phase + line));
      sceneContext.strokeStyle = line === 1 ? `rgba(120, 230, 255, ${shimmer})` : `rgba(255, 110, 190, ${shimmer})`;
      sceneContext.lineWidth = 1.5;
      sceneContext.beginPath();
      const offset = Math.sin(seconds * 1.2 + puddle.phase + line) * puddle.width * 0.15;
      sceneContext.moveTo(puddle.x - puddle.width * 0.5 + offset, puddle.y - puddle.width * 0.06 + line * puddle.width * 0.05);
      sceneContext.lineTo(puddle.x + puddle.width * 0.3 + offset, puddle.y - puddle.width * 0.06 + line * puddle.width * 0.05);
      sceneContext.stroke();
    }
  }

  const cycle = REDUCED_MOTION ? 0 : seconds % 14;
  const lit = cycle < 6 ? 2 : cycle < 7.5 ? 1 : 0;
  for (const { x, top, unit } of cityLife.lights) {
    ["255, 70, 90", "255, 200, 70", "80, 255, 160"].forEach((color, index) => {
      if (index !== lit) return;
      const y = top + unit * (0.09 + index * 0.16);
      sceneContext.fillStyle = `rgb(${color})`;
      sceneContext.beginPath();
      sceneContext.arc(x, y, unit * 0.05, 0, Math.PI * 2);
      sceneContext.fill();
      const glow = unit * 0.3;
      sceneContext.drawImage(index === 0 ? tailGlow : lampGlow, x - glow / 2, y - glow / 2, glow, glow);
    });
  }
}

// A sign now and then flickers off for a moment, like a tube about to go; only signs
// nothing nearer covers, so the flicker never shows through what stands in front.
function drawNeonFlicker(time) {
  if (REDUCED_MOTION) return;
  for (const sign of cityLife.signs || []) {
    const cycle = (time + sign.phase) % 9000;
    if (cycle > 160 && !(cycle > 300 && cycle < 380)) continue;
    paintNeonSign(sceneContext, sign, true);
  }
}

function drawCity(time) {
  sceneContext.drawImage(skyLayer.canvas, 0, 0);
  drawStars(time);
  drawShootingStar(time);
  drawBlimp(time);
  drawClouds(time);
  drawGulls(time);
  drawGlints(time);
  drawVessels(time);
  sceneContext.drawImage(cityLayer.canvas, 0, 0);
  drawSwayingPalms(time);
  drawNeonFlicker(time);
  drawCityLife(time);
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
  for (const layer of [skyLayer, landLayer, cityLayer]) {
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
  paintForegroundPalms();
  cityPainted = false;
  if (mode !== "drive") ensureCity();
}

function drawScene(time) {
  sceneContext.drawImage(skyLayer.canvas, 0, 0);
  drawStars(time);
  drawShootingStar(time);
  drawBlimp(time);
  drawClouds(time);
  drawGulls(time);
  drawGlints(time);
  drawVessels(time);
  sceneContext.drawImage(landLayer.canvas, 0, 0);
  drawBeacons(time);
  drawRoadSurface();
  drawLaneMarks();
  drawBillboards();
  drawTraffic(time);
  drawSkaters(time);
  drawRoadside();
  drawDust(time);
  drawForegroundPalms(time);
}

function resizeScene() {
  sceneWidth = sceneEl.width = window.innerWidth;
  sceneHeight = sceneEl.height = window.innerHeight;
  paintLayers();
  placeStars();
  placeClouds();
  placeGlints();
  placeDust();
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
  paintLifeSprites();
  document.fonts?.ready.then(() => {
    paintLifeSprites();
    if (cityPainted) {
      cityPainted = false;
      if (mode !== "drive") ensureCity();
    }
  });
  resizeScene();
  nextShootingStar = performance.now() + 3000;
  if (!REDUCED_MOTION) requestAnimationFrame(animateScene);
}
