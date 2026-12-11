/*
 * Shared color math for the player (player.js) and the guide (guide.js).
 * Loaded as a classic script so the pages also work when opened from disk (file://).
 */

const SAMPLE_SIZE = 64; // every image is drawn into a 64×64 canvas before clustering
const MAX_ROUNDS = 20;
const TOLERANCE = 1; // stop when no centroid moves 1 unit or more (compared as squared distance)
const DEFAULT_SEED = 1; // fixed seed: the player and the guide get the same result for the same image

/* ---------- Pixels ---------- */

/** Draws the image into a small canvas and returns its visible pixels as [r, g, b] points. */
function readPixels(image, size = SAMPLE_SIZE) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, size, size);
  const imageData = context.getImageData(0, 0, size, size);

  const pixels = [];
  const positions = []; // index of each kept pixel in the 64×64 grid, to paint results back
  for (let i = 0; i < imageData.data.length; i += 4) {
    const alpha = imageData.data[i + 3];
    if (alpha <= 128) continue; // mostly transparent pixels have no visible color
    pixels.push([imageData.data[i], imageData.data[i + 1], imageData.data[i + 2]]);
    positions.push(i / 4);
  }
  return { pixels, positions, size, imageData };
}

/** Builds a size×size image where each kept pixel is painted with the color of its group. */
function paintGroups(sample, labels, colors) {
  const out = new ImageData(sample.size, sample.size);
  labels.forEach((group, i) => {
    const offset = sample.positions[i] * 4;
    const [r, g, b] = colors[group];
    out.data[offset] = r;
    out.data[offset + 1] = g;
    out.data[offset + 2] = b;
    out.data[offset + 3] = 255;
  });
  return out;
}

/* ---------- k-means ---------- */

/** Small seeded random generator (mulberry32), so results repeat for the same image. */
function createRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Squared distance between two colors. The square root is skipped: it never changes which is closer. */
function distanceSquared(a, b) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function nearestCentroid(pixel, centroids) {
  let best = 0;
  for (let j = 1; j < centroids.length; j++) {
    if (distanceSquared(pixel, centroids[j]) < distanceSquared(pixel, centroids[best])) best = j;
  }
  return best;
}

/** k-means++ seeding: the first seed is random, later seeds favor pixels far from every seed so far. */
function pickSeeds(pixels, k, random) {
  const seeds = [pixels[Math.floor(random() * pixels.length)].slice()];
  while (seeds.length < k) {
    const weights = pixels.map((p) => Math.min(...seeds.map((s) => distanceSquared(p, s))));
    let target = random() * weights.reduce((sum, w) => sum + w, 0);
    let index = 0;
    while (index < pixels.length - 1 && target >= weights[index]) {
      target -= weights[index];
      index++;
    }
    seeds.push(pixels[index].slice());
  }
  return seeds;
}

/**
 * Groups the pixels into k colors.
 * Returns the palette (biggest group first), the seeds, every round (for the guide figures)
 * and, for each pixel, the index of its palette color.
 */
function kmeans(pixels, k, { seed = DEFAULT_SEED, maxRounds = MAX_ROUNDS, tolerance = TOLERANCE } = {}) {
  const random = createRandom(seed);
  const seeds = pickSeeds(pixels, k, random);
  let centroids = seeds.map((s) => s.slice());
  let labels = new Array(pixels.length);
  const rounds = [];

  for (let round = 0; round < maxRounds; round++) {
    // Assignment: every pixel joins its nearest centroid.
    labels = pixels.map((p) => nearestCentroid(p, centroids));

    // Update: every centroid moves to the mean of its pixels.
    const sums = centroids.map(() => [0, 0, 0, 0]);
    pixels.forEach((p, i) => {
      const sum = sums[labels[i]];
      sum[0] += p[0];
      sum[1] += p[1];
      sum[2] += p[2];
      sum[3] += 1;
    });
    let largestMove = 0;
    centroids = centroids.map((old, j) => {
      const [r, g, b, count] = sums[j];
      if (count === 0) return old; // an empty group keeps its old color
      const next = [r / count, g / count, b / count];
      largestMove = Math.max(largestMove, distanceSquared(next, old));
      return next;
    });

    rounds.push({ centroids: centroids.map((c) => c.slice()), labels: labels.slice(), move: Math.sqrt(largestMove) });
    if (largestMove < tolerance) break;
  }

  const counts = centroids.map((_, j) => labels.filter((label) => label === j).length);
  const order = centroids
    .map((_, j) => j)
    .filter((j) => counts[j] > 0)
    .sort((a, b) => counts[b] - counts[a]);
  const palette = order.map((j) => ({ color: centroids[j].map(Math.round), count: counts[j] }));
  const paletteIndex = new Map(order.map((j, rank) => [j, rank]));

  return {
    palette,
    seeds,
    rounds,
    labels: labels.map((label) => paletteIndex.get(label)),
    converged: rounds[rounds.length - 1].move < Math.sqrt(tolerance),
  };
}

/* ---------- Color helpers ---------- */

function toHex(color) {
  return '#' + color.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** WCAG relative luminance (0 = black, 1 = white) of an sRGB color. */
function relativeLuminance(color) {
  const [r, g, b] = color.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colors, from 1 (none) to 21 (black on white). */
function contrastRatio(a, b) {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** "Source over" compositing: a top color with opacity `alpha` painted over a bottom color. */
function composite(top, alpha, bottom) {
  return top.map((v, i) => alpha * v + (1 - alpha) * bottom[i]);
}

/* ---------- Cover hand-off between the two pages ---------- */

const STORAGE_KEY = 'dominant-colors:cover';

function saveCover(cover) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cover));
  } catch {
    // Storage full or blocked: the player still works, the guide falls back to its sample image.
  }
}

function loadCover() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

if (typeof module !== 'undefined') {
  module.exports = { kmeans, distanceSquared, toHex, relativeLuminance, contrastRatio, composite, createRandom };
}
