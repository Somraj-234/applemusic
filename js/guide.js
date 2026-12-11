/* Guide page: reruns the player's pipeline on the same cover and fills every number and figure. */

const OVERLAY_ALPHA = 0.18; // same value as the player's --overlay-opacity
const WHITE = [255, 255, 255];

/* ---------- Ctrl/⌘ + hover shows link underlines ---------- */

function trackModifierKey(event) {
  document.documentElement.classList.toggle('mod-held', event.ctrlKey || event.metaKey);
}
window.addEventListener('keydown', trackModifierKey);
window.addEventListener('keyup', trackModifierKey);
window.addEventListener('pointermove', trackModifierKey);
window.addEventListener('blur', () => document.documentElement.classList.remove('mod-held'));

/* ---------- Cover ---------- */

/** A generated sunset, used when the player has not stored a cover in this tab. */
function createSampleCover() {
  const size = 600;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');

  const sky = context.createLinearGradient(0, 0, 0, size * 0.6);
  sky.addColorStop(0, '#3b2a6b');
  sky.addColorStop(0.55, '#d9534f');
  sky.addColorStop(1, '#f5a65b');
  context.fillStyle = sky;
  context.fillRect(0, 0, size, size * 0.6);

  context.fillStyle = '#ffd166';
  context.beginPath();
  context.arc(size * 0.5, size * 0.6, size * 0.16, Math.PI, 0);
  context.fill();

  const sea = context.createLinearGradient(0, size * 0.6, 0, size);
  sea.addColorStop(0, '#1d3b6e');
  sea.addColorStop(1, '#0b1a33');
  context.fillStyle = sea;
  context.fillRect(0, size * 0.6, size, size * 0.4);

  return { src: canvas.toDataURL('image/png'), name: 'Sample sunset', width: size, height: size, k: 5, isSample: true };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The cover could not be read.'));
    image.src = src;
  });
}

/* ---------- Filling text ---------- */

function setValue(key, text) {
  document.querySelectorAll(`[data-value="${key}"]`).forEach((element) => {
    element.textContent = text;
  });
}

function setSwatch(key, color) {
  document.querySelectorAll(`[data-swatch="${key}"]`).forEach((element) => {
    element.style.setProperty('--swatch', toHex(color));
  });
}

function figures(key) {
  return document.querySelectorAll(`[data-figure="${key}"]`);
}

const formatNumber = (n) => Math.round(n).toLocaleString();
const formatColor = (c) => `(${c.map(Math.round).join(', ')})`;
const percentOf = (part, total) => `${((part / total) * 100).toFixed(1)}%`;

function fillValues(cover, sample, result) {
  const { palette, seeds, rounds, labels } = result;
  const kept = sample.pixels.length;
  const k = seeds.length;
  const fullPixels = cover.width * cover.height;

  setValue('source', cover.isSample ? 'a generated sample image' : `your cover “${cover.name}”`);
  setValue('width', formatNumber(cover.width));
  setValue('height', formatNumber(cover.height));
  setValue('pixelCount', formatNumber(fullPixels));
  setValue('keptCount', formatNumber(kept));
  setValue('droppedCount', formatNumber(sample.size * sample.size - kept));
  setValue('k', String(k));
  setValue('roundCount', String(rounds.length));
  setValue('workCount', formatNumber(kept * k * rounds.length));
  setValue('fullWorkCount', formatNumber(fullPixels * k * rounds.length));
  setValue('speedup', formatNumber(fullPixels / kept));
  setValue('firstMove', rounds[0].move.toFixed(1));
  setValue('paletteCount', String(palette.length));

  const lastMove = rounds[rounds.length - 1].move.toFixed(2);
  setValue(
    'convergenceText',
    result.converged
      ? `settled after ${rounds.length} round${rounds.length > 1 ? 's' : ''}: the last largest move was ${lastMove}.`
      : `hit the 20-round limit; the last largest move was still ${lastMove}.`,
  );

  // Distance example: the middle input pixel against its own color and the farthest palette color
  const exampleIndex = Math.floor(kept / 2);
  const example = sample.pixels[exampleIndex];
  const nearest = palette[labels[exampleIndex]].color;
  const far = palette
    .map((p) => p.color)
    .reduce((best, color) => (distanceSquared(example, color) > distanceSquared(example, best) ? color : best));
  setValue('examplePixel', formatColor(example));
  setValue('nearestHex', toHex(nearest));
  setValue('farHex', toHex(far));
  setValue('exampleD2Near', formatNumber(distanceSquared(example, nearest)));
  setValue('exampleD2Far', formatNumber(distanceSquared(example, far)));
  setSwatch('example', example);
  setSwatch('nearest', nearest);
  setSwatch('far', far);

  const base = palette[0].color;
  const dimmed = composite([0, 0, 0], OVERLAY_ALPHA, base);
  setValue('baseHex', toHex(base));
  setValue('baseDimmedHex', toHex(dimmed));
  setValue('contrastBefore', contrastRatio(WHITE, base).toFixed(1));
  setValue('contrastAfter', contrastRatio(WHITE, dimmed).toFixed(1));
  setSwatch('base', base);
  setSwatch('baseDimmed', dimmed);
}

/* ---------- Figures ---------- */

function drawImageData(canvas, imageData) {
  canvas.getContext('2d').putImageData(imageData, 0, 0);
}

function drawImages(cover, sample, result) {
  const { palette, seeds, rounds, labels } = result;
  figures('original').forEach((img) => (img.src = cover.src));
  figures('pixels').forEach((canvas) => drawImageData(canvas, sample.imageData));
  // Round 1 labels are the assignment to the seeds, before any center moved
  figures('seeded').forEach((canvas) => drawImageData(canvas, paintGroups(sample, rounds[0].labels, seeds)));
  figures('quantized').forEach((canvas) => drawImageData(canvas, paintGroups(sample, labels, palette.map((p) => p.color))));
}

function drawMiniBackgrounds(result) {
  const colors = result.palette.map((p) => toHex(p.color));
  const minis = [...figures('mini'), ...figures('mini-final')];
  minis.forEach((mini) => {
    mini.style.setProperty('--base', colors[0]);
    for (let i = 0; i < 4; i++) mini.style.setProperty(`--c${i + 1}`, colors[i % colors.length]);
  });
}

function drawSeeds(result) {
  const [list] = figures('seeds');
  list.innerHTML = result.seeds
    .map((seed, i) => `<li><i style="--swatch: ${toHex(seed)}"></i>${i + 1} · ${toHex(seed)}</li>`)
    .join('');
}

function drawRounds(sample, result) {
  const [strip] = figures('rounds');
  const [table] = figures('rounds-table');
  strip.replaceChildren(
    ...result.rounds.map((round, i) => {
      const item = document.createElement('li');
      const canvas = document.createElement('canvas');
      canvas.width = sample.size;
      canvas.height = sample.size;
      canvas.className = 'pixelated';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Groups after round ${i + 1}`);
      drawImageData(canvas, paintGroups(sample, round.labels, round.centroids.map((c) => c.map(Math.round))));
      const label = document.createElement('span');
      label.textContent = `Round ${i + 1} · moved ${round.move.toFixed(1)}`;
      item.append(canvas, label);
      return item;
    }),
  );
  table.innerHTML = result.rounds
    .map((round, i) => `<tr><td>${i + 1}</td><td>${round.move.toFixed(2)}</td></tr>`)
    .join('');
}

function drawPalette(sample, result) {
  const { palette } = result;
  const total = sample.pixels.length;
  const [bar] = figures('share-bar');
  const [table] = figures('palette-table');

  bar.innerHTML = palette
    .map((p) => `<i style="--swatch: ${toHex(p.color)}; --share: ${p.count}" title="${toHex(p.color)} · ${percentOf(p.count, total)}"></i>`)
    .join('');

  table.innerHTML = palette
    .map((p, rank) => {
      const circles = [0, 1, 2, 3].filter((i) => i % palette.length === rank).map((i) => `circle ${i + 1}`);
      const uses = [rank === 0 ? 'base fill' : null, ...circles].filter(Boolean).join(', ') || '–';
      return `<tr>
        <td>${rank + 1}</td>
        <td><span class="inline-swatch" style="--swatch: ${toHex(p.color)}"></span> ${toHex(p.color)}</td>
        <td>${formatColor(p.color)}</td>
        <td>${formatNumber(p.count)}</td>
        <td>${percentOf(p.count, total)}</td>
        <td>${uses}</td>
      </tr>`;
    })
    .join('');
}

function drawContrast(result) {
  const base = result.palette[0].color;
  figures('contrast-before').forEach((el) => el.style.setProperty('--swatch', toHex(base)));
  figures('contrast-after').forEach((el) => el.style.setProperty('--swatch', toHex(composite([0, 0, 0], OVERLAY_ALPHA, base))));
}

/* ---------- RGB scatter plot ---------- */

/**
 * Orthographic view of the RGB cube: turned 40° around the green axis and tilted 25°,
 * so black sits at the bottom, white at the top, and the three primaries spread around.
 */
function createProjection(width, height) {
  const yaw = (-40 * Math.PI) / 180;
  const pitch = (25 * Math.PI) / 180;
  const scale = 1.1;
  return ([r, g, b]) => {
    const x = r - 127.5;
    const y = g - 127.5;
    const z = b - 127.5;
    const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
    const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
    const y2 = y * Math.cos(pitch) - z1 * Math.sin(pitch);
    return [width / 2 + x1 * scale, height / 2 - y2 * scale];
  };
}

function drawScatter(sample, result) {
  const [canvas] = figures('scatter');
  const width = 560;
  const height = 460;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const context = canvas.getContext('2d');
  context.scale(ratio, ratio);
  const project = createProjection(width, height);

  // Cube edges: every pair of corners that differ in exactly one channel
  const corners = [];
  for (const r of [0, 255]) for (const g of [0, 255]) for (const b of [0, 255]) corners.push([r, g, b]);
  context.strokeStyle = 'rgb(0 0 0 / 0.14)';
  context.lineWidth = 1;
  corners.forEach((a, i) =>
    corners.slice(i + 1).forEach((b) => {
      if (a.filter((v, axis) => v !== b[axis]).length !== 1) return;
      const [x1, y1] = project(a);
      const [x2, y2] = project(b);
      context.beginPath();
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
      context.stroke();
    }),
  );

  const cornerLabels = [
    [[0, 0, 0], 'black'],
    [[255, 255, 255], 'white'],
    [[255, 0, 0], 'red'],
    [[0, 255, 0], 'green'],
    [[0, 0, 255], 'blue'],
  ];
  context.font = '500 12px "SF Pro Display", system-ui, sans-serif';
  context.fillStyle = '#82827c';
  context.textAlign = 'center';
  cornerLabels.forEach(([color, text]) => {
    const [x, y] = project(color);
    context.fillText(text, x, y + (color[1] === 255 || text === 'white' ? -8 : 16));
  });

  sample.pixels.forEach((pixel) => {
    const [x, y] = project(pixel);
    context.fillStyle = `rgb(${pixel.join(' ')} / 0.75)`;
    context.fillRect(x - 1.5, y - 1.5, 3, 3);
  });

  result.seeds.forEach((seed) => {
    const [x, y] = project(seed);
    context.strokeStyle = '#21201c';
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(x - 4, y - 4);
    context.lineTo(x + 4, y + 4);
    context.moveTo(x + 4, y - 4);
    context.lineTo(x - 4, y + 4);
    context.stroke();
  });

  result.palette.forEach(({ color }) => {
    const [x, y] = project(color);
    context.beginPath();
    context.arc(x, y, 9, 0, Math.PI * 2);
    context.fillStyle = toHex(color);
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = '#fff';
    context.stroke();
    context.lineWidth = 1;
    context.strokeStyle = '#21201c';
    context.stroke();
  });
}

/* ---------- Start ---------- */

async function start() {
  const stored = loadCover();
  const cover = stored || createSampleCover();
  document.getElementById('sampleNote').hidden = Boolean(stored);

  const image = await loadImage(cover.src);
  const sample = readPixels(image);
  if (sample.pixels.length === 0) return;
  const k = Math.min(cover.k || 5, sample.pixels.length);
  const result = kmeans(sample.pixels, k);

  fillValues(cover, sample, result);
  drawImages(cover, sample, result);
  drawMiniBackgrounds(result);
  drawSeeds(result);
  drawRounds(sample, result);
  drawPalette(sample, result);
  drawContrast(result);
  drawScatter(sample, result);

  // Figures and tables were filled after the first scroll, so jump to the linked section again
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (target) target.scrollIntoView();
}

start();
