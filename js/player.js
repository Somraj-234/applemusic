/* Player page: loads a cover, finds its colors, paints the background, runs the step demo and the explainer. */

const COVER_MAX_SIDE = 800; // the cover is stored at this size so both pages work on identical pixels
const AUTO_ADVANCE_MS = 4000;
const K_MIN = 1; // the scrubber shows 0–10, but k-means needs at least one color
const K_MAX = 10;
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']; // order of the .spot-1…4 boxes
const OVERLAY_ALPHA = 0.18; // keep in sync with --overlay-opacity in player.css

/*
 * Step demo, from the original cover (first) to the finished background (last).
 * "Previous" goes toward the original, "next" toward the final result.
 * `classes` are body classes from player.css; `line` is the explainer line for the step.
 */
const STEPS = [
  { name: 'Start: the original cover', line: 'size', classes: ['show-image', 'show-original'] },
  { name: 'The 64 × 64 input pixels', line: 'downscale', classes: ['show-image', 'show-pixels'] },
  { name: 'k-means result: every pixel painted with its group color', line: 'result', classes: ['show-image', 'show-quantized'] },
  { name: 'Base fill: the biggest color', line: 'base', classes: ['no-overlay', 'no-drift', 'no-blur', 'no-blobs'] },
  { name: 'Circles added, still sharp', line: 'circles', classes: ['no-overlay', 'no-drift', 'no-blur'] },
  { name: 'Blur added', line: 'blur', classes: ['no-overlay', 'no-drift'] },
  { name: 'Motion added', line: 'drift', classes: ['no-overlay'] },
  { name: 'Final result: dark overlay added', line: 'overlay', classes: [] },
];
const FINAL_STEP = STEPS.length - 1;
const ALL_STEP_CLASSES = [...new Set(STEPS.flatMap((step) => step.classes))];

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const elements = {
  backdrop: document.getElementById('backdrop'),
  blobs: document.querySelectorAll('.blob'),
  blobTags: document.querySelectorAll('.tag-blob'),
  baseTag: document.querySelector('.tag-base'),
  stepQuantized: document.getElementById('stepQuantized'),
  stepPixels: document.getElementById('stepPixels'),
  stepOriginal: document.getElementById('stepOriginal'),
  cover: document.getElementById('cover'),
  coverImage: document.getElementById('coverImage'),
  coverEmpty: document.getElementById('coverEmpty'),
  fileInput: document.getElementById('fileInput'),
  title: document.getElementById('title'),
  kLabel: document.getElementById('kLabel'),
  scrubber: document.getElementById('scrubber'),
  kInput: document.getElementById('kInput'),
  stepBack: document.getElementById('stepBack'),
  stepNext: document.getElementById('stepNext'),
  playPause: document.getElementById('playPause'),
  stepCaption: document.getElementById('stepCaption'),
  annotate: document.getElementById('annotate'),
  download: document.getElementById('download'),
  swatches: document.getElementById('swatches'),
  status: document.getElementById('status'),
  lyrics: document.getElementById('lyrics'),
};

const state = {
  cover: null, // { src, name, width, height, k }
  sample: null, // output of readPixels()
  result: null, // output of kmeans()
  lines: [], // explainer lines on screen: [{ id, html }]
  step: FINAL_STEP,
  activeLine: 0,
  autoAdvance: !reduceMotion,
  timer: null,
};

/* ---------- Loading a cover ---------- */

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The image could not be read.'));
    image.src = src;
  });
}

/** Scales the file down to COVER_MAX_SIDE and keeps it as a data URL for this tab's session. */
async function openFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    setStatus('That file is not an image.');
    return;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const scale = Math.min(1, COVER_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);

    // PNG keeps transparency; JPEG keeps big photos small enough for sessionStorage.
    const type = file.type === 'image/png' || file.type === 'image/webp' ? 'image/png' : 'image/jpeg';
    const cover = {
      src: canvas.toDataURL(type, 0.9),
      name: file.name.replace(/\.[^.]+$/, ''),
      width: image.naturalWidth,
      height: image.naturalHeight,
      k: currentK(),
    };
    saveCover(cover);
    await showCover(cover);
  } catch (error) {
    setStatus(error.message);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function showCover(cover) {
  state.cover = cover;
  const image = await loadImage(cover.src);
  elements.coverImage.src = cover.src;
  elements.coverImage.hidden = false;
  elements.coverEmpty.hidden = true;
  elements.stepOriginal.src = cover.src;
  elements.title.textContent = cover.name;
  setK(cover.k);

  state.sample = readPixels(image);
  analyse();
}

/** Runs k-means for the current k and redraws everything that depends on the result. */
function analyse() {
  const { sample } = state;
  if (!sample) return;
  if (sample.pixels.length === 0) {
    setStatus('This image has no visible pixels.');
    return;
  }
  const k = Math.min(currentK(), sample.pixels.length);
  state.result = kmeans(sample.pixels, k);

  renderSwatches();
  paintBackground();
  paintStepImages();
  renderLines(buildStory());
  setStep(state.step);
  setStatus(`${state.result.palette.length} colors from ${sample.pixels.length.toLocaleString()} pixels.`);
}

/* ---------- k on the scrubber ---------- */

function currentK() {
  return Math.max(K_MIN, Number(elements.kInput.value));
}

/** Sets the scrubber position and every k label. Values under K_MIN snap up to K_MIN. */
function setK(value) {
  const k = Math.min(K_MAX, Math.max(K_MIN, Math.round(value)));
  elements.kInput.value = k;
  elements.kInput.setAttribute('aria-valuetext', `k = ${k}`);
  elements.scrubber.style.setProperty('--value', k / K_MAX);
  elements.kLabel.textContent = `k = ${k}`;
}

/* ---------- Palette and background ---------- */

function renderSwatches() {
  const { palette } = state.result;
  const total = state.sample.pixels.length;
  elements.swatches.replaceChildren(
    ...palette.map(({ color, count }) => {
      const hex = toHex(color);
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'swatch';
      button.setAttribute('aria-label', `Copy ${hex}, ${percent(count, total)} of the image`);
      button.innerHTML = `<span class="swatch-color" style="--swatch: ${hex}"></span><span class="swatch-hex">${hex}</span><span>${percent(count, total)}</span>`;
      button.addEventListener('click', () => copyHex(hex));
      item.append(button);
      return item;
    }),
  );
}

/** Biggest color is the base fill; the top four colors go to the corner circles (repeated when k < 4). */
function paintBackground() {
  const { palette } = state.result;
  const base = toHex(palette[0].color);
  elements.backdrop.style.backgroundColor = base;
  setTag(elements.baseTag, base, `Base fill · ${base}`);

  elements.blobs.forEach((blob, i) => {
    const hex = toHex(palette[i % palette.length].color);
    blob.style.backgroundColor = hex;
    setTag(elements.blobTags[i], hex, `Circle ${i + 1} · ${hex}`);
  });
}

function setTag(tag, hex, text) {
  tag.innerHTML = `<i style="--swatch: ${hex}"></i>`;
  tag.append(text);
}

function paintStepImages() {
  const { sample, result } = state;
  elements.stepPixels.getContext('2d').putImageData(sample.imageData, 0, 0);
  const colors = result.palette.map((p) => p.color);
  elements.stepQuantized.getContext('2d').putImageData(paintGroups(sample, result.labels, colors), 0, 0);
}

/* ---------- Step demo ---------- */

function setStep(index) {
  state.step = Math.max(0, Math.min(FINAL_STEP, index));
  const step = STEPS[state.step];
  document.body.classList.remove(...ALL_STEP_CLASSES);
  document.body.classList.add(...step.classes);

  const ready = Boolean(state.result);
  elements.stepBack.disabled = !ready || state.step === 0;
  elements.stepNext.disabled = !ready || state.step === FINAL_STEP;
  elements.download.disabled = !ready;
  if (!ready) return;

  elements.stepCaption.innerHTML = `<b>Step ${state.step + 1} / ${STEPS.length}</b> · `;
  elements.stepCaption.append(step.name);
}

function moveStep(direction) {
  setStep(state.step + direction);
  setAutoAdvance(false); // stay on the line that explains this step
  const lineIndex = state.lines.findIndex((line) => line.id === STEPS[state.step].line);
  if (lineIndex >= 0) setActiveLine(lineIndex);
}

/* ---------- Explainer lines ---------- */

const link = (anchor, text) => `<a href="guide.html#${anchor}">${text}</a>`;
const dot = (color) => `<span class="dot" style="--swatch: ${toHex(color)}"></span>`;
const percent = (part, total) => `${Math.round((part / total) * 100)}%`;

/** One line per step, filled with this image's real numbers. Each line links to its guide section. */
function buildStory() {
  const { cover, sample, result } = state;
  const { palette, seeds, rounds } = result;
  const total = sample.size * sample.size;
  const dropped = total - sample.pixels.length;
  const example = sample.pixels[Math.floor(sample.pixels.length / 2)];
  const lastMove = rounds[rounds.length - 1].move;
  const base = palette[0].color;
  const behindText = composite([0, 0, 0], OVERLAY_ALPHA, base);

  return [
    { id: 'size', html: `This cover is ${cover.width} × ${cover.height}: ${(cover.width * cover.height).toLocaleString()} ${link('pixels', 'pixels')}.` },
    { id: 'downscale', html: `First it is drawn into a hidden ${link('downscale', '64 × 64 canvas')}: ${total.toLocaleString()} pixels${dropped ? `, ${dropped} see-through ones dropped` : ''}. The colors stay, the math gets much faster.` },
    { id: 'rgb', html: `Every pixel becomes a point in ${link('rgb-space', '3D color space')}, with red, green and blue as the axes. This one sits at ${dot(example)} (${example.join(', ')}).` },
    { id: 'k', html: `You asked for ${link('choosing-k', `k = ${seeds.length}`)} colors. Seed 1 is a random pixel: ${dot(seeds[0])} <code>${toHex(seeds[0])}</code>.` },
    { id: 'seeds', html: `The other seeds are random too, but ${link('kmeans-plus-plus', 'colors far from the seeds so far')} are likelier picks: ${seeds.slice(1).map(dot).join('') || 'none needed for k = 1'}` },
    { id: 'assign', html: `Round 1: every pixel joins its ${link('distance', 'closest seed')}, measured as Δr² + Δg² + Δb².` },
    { id: 'update', html: `Then each seed moves to the ${link('update', 'average color')} of its pixels. The biggest move in round 1: ${rounds[0].move.toFixed(1)} units.` },
    {
      id: 'converge',
      html: result.converged
        ? `Repeat. After ${rounds.length} round${rounds.length > 1 ? 's' : ''} the biggest move was ${lastMove.toFixed(2)}, under 1, so it ${link('convergence', 'stopped')}.`
        : `It ${link('convergence', 'stopped')} at the ${MAX_ROUNDS}-round limit; the last move was still ${lastMove.toFixed(2)}.`,
    },
    { id: 'result', html: `Final colors, ${link('ranking', 'biggest group first')}: ${palette.map((p) => `${dot(p.color)}${percent(p.count, sample.pixels.length)}`).join(' ')}` },
    { id: 'base', html: `Background layer 1: a ${link('background-base', 'flat fill')} of the biggest color ${dot(base)} <code>${toHex(base)}</code>.` },
    { id: 'circles', html: `Layer 2: ${link('circles', 'four huge circles')}, each 70% of the screen's long side, off the corners: ${CORNERS.map((corner, i) => `${corner} ${dot(palette[i % palette.length].color)}`).join(', ')}.` },
    { id: 'blur', html: `Each circle gets a ${link('gaussian-blur', '90px Gaussian blur')}, which turns its hard edge into a long, soft fade.` },
    { id: 'mix', html: `The circles are 90% opaque, so where the fades overlap ${link('compositing', 'the colors mix')}. That is the whole "gradient": no CSS gradient, only blurred shapes.` },
    { id: 'drift', html: `Each circle ${link('motion', 'drifts on its own 24–33 s loop')}, out of step with the others, so the background never stands still.` },
    { id: 'overlay', html: `Layer 3: ${link('overlay', '18% black')} on top so white text stays readable. White on the base color now has ${link('contrast', 'contrast')} ${contrastRatio([255, 255, 255], behindText).toFixed(1)} : 1.` },
  ];
}

function renderLines(lines) {
  state.lines = lines;
  elements.lyrics.innerHTML = lines
    .map((line) => `<li class="line" tabindex="0" data-id="${line.id}">${line.html}</li>`)
    .join('');
  setActiveLine(0);
}

function setActiveLine(index) {
  const lineElements = elements.lyrics.querySelectorAll('.line');
  if (lineElements.length === 0) return;
  state.activeLine = (index + lineElements.length) % lineElements.length;
  lineElements.forEach((line, i) => line.classList.toggle('is-active', i === state.activeLine));

  const active = lineElements[state.activeLine];
  const top = active.offsetTop - elements.lyrics.clientHeight / 2 + active.offsetHeight / 2;
  elements.lyrics.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' });
  scheduleNextLine();
}

function scheduleNextLine() {
  clearTimeout(state.timer);
  if (state.autoAdvance) state.timer = setTimeout(() => setActiveLine(state.activeLine + 1), AUTO_ADVANCE_MS);
}

function setAutoAdvance(on) {
  state.autoAdvance = on;
  document.body.classList.toggle('is-paused', !on);
  const label = on ? 'Pause auto-scroll' : 'Resume auto-scroll';
  elements.playPause.setAttribute('aria-label', label);
  elements.playPause.dataset.tip = label;
  scheduleNextLine();
}

/* ---------- Export ---------- */

/** Paints the final background (every layer, whatever step is on screen) at screen size × pixel ratio and saves it as a PNG. */
function downloadBackground() {
  const scale = Math.min(devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(innerWidth * scale);
  canvas.height = Math.round(innerHeight * scale);
  const ctx = canvas.getContext('2d');
  const styles = getComputedStyle(document.documentElement);
  const blur = parseFloat(styles.getPropertyValue('--blob-blur')) * scale;
  const { palette } = state.result;

  ctx.fillStyle = toHex(palette[0].color);
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // The circle is drawn off-canvas and only its shadow lands on it: shadowBlur works in every browser,
  // ctx.filter does not. shadowBlur is twice the Gaussian deviation that CSS blur() uses.
  const offset = canvas.width * 4;
  ctx.globalAlpha = parseFloat(styles.getPropertyValue('--blob-opacity'));
  ctx.shadowBlur = blur * 2;
  ctx.shadowOffsetX = offset;
  elements.blobs.forEach((blob, i) => {
    const box = blob.getBoundingClientRect(); // includes the current drift, so the file matches the screen
    ctx.shadowColor = toHex(palette[i % palette.length].color);
    ctx.beginPath();
    ctx.arc((box.left + box.width / 2) * scale - offset, (box.top + box.height / 2) * scale, (box.width / 2) * scale, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.shadowColor = 'transparent';
  ctx.globalAlpha = 1;
  ctx.fillStyle = `rgb(0 0 0 / ${OVERLAY_ALPHA})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  canvas.toBlob((blob) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${elements.title.textContent.trim() || 'cover'} background.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setStatus(`Saved ${canvas.width} × ${canvas.height} PNG`);
  });
}

/* ---------- Small helpers ---------- */

function setStatus(text) {
  elements.status.textContent = text;
}

async function copyHex(hex) {
  try {
    await navigator.clipboard.writeText(hex);
    setStatus(`Copied ${hex}`);
  } catch {
    setStatus(`Copy blocked by the browser: ${hex}`);
  }
}

/* ---------- Events ---------- */

elements.fileInput.addEventListener('change', (event) => openFile(event.target.files[0]));

// Drop anywhere on the page; the cover shows where the drop goes.
window.addEventListener('dragover', (event) => {
  event.preventDefault();
  elements.cover.classList.add('is-dragging');
});
window.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) elements.cover.classList.remove('is-dragging');
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  elements.cover.classList.remove('is-dragging');
  openFile(event.dataTransfer.files[0]);
});

elements.kInput.addEventListener('input', () => {
  const before = state.result ? state.result.seeds.length : null;
  setK(elements.kInput.value);
  if (state.cover) {
    state.cover.k = currentK();
    saveCover(state.cover);
  }
  if (currentK() !== before) analyse(); // dragging inside one step does not rerun k-means
});

elements.stepBack.addEventListener('click', () => moveStep(-1));
elements.stepNext.addEventListener('click', () => moveStep(1));
elements.download.addEventListener('click', downloadBackground);
elements.playPause.addEventListener('click', () => setAutoAdvance(!state.autoAdvance));

elements.annotate.addEventListener('click', () => {
  const on = elements.annotate.getAttribute('aria-pressed') !== 'true';
  elements.annotate.setAttribute('aria-pressed', String(on));
  document.body.classList.toggle('annotate', on);
});

// A click or Enter on a line makes it the active line; links inside still navigate.
elements.lyrics.addEventListener('click', (event) => {
  const line = event.target.closest('.line');
  if (line) setActiveLine([...elements.lyrics.children].indexOf(line));
});
elements.lyrics.addEventListener('keydown', (event) => {
  const line = event.target.closest('.line');
  if (line === event.target && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    setActiveLine([...elements.lyrics.children].indexOf(line));
  }
});

/* ---------- Start ---------- */

setAutoAdvance(state.autoAdvance);
setK(elements.kInput.value);
setStep(FINAL_STEP);
// Without a saved cover, the intro lines already in index.html stay and start scrolling.
setActiveLine(0);
const savedCover = loadCover();
if (savedCover) showCover(savedCover).catch(() => setStatus('The saved cover could not be loaded.'));
