// Face detection + recognition in the browser (face-api.js). Models are served from /face-models.
// The library (~1.5 MB, TensorFlow.js) is loaded on demand so other pages stay light.
let faceapi;
let loading;
export function loadFaceModels() {
  loading ||= import('@vladmandic/face-api')
    .then((mod) => {
      faceapi = mod;
      return Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri('/face-models'),
        faceapi.nets.faceLandmark68Net.loadFromUri('/face-models'),
        faceapi.nets.faceRecognitionNet.loadFromUri('/face-models'),
      ]);
    })
    .catch((e) => {
    loading = null; // allow a retry
    throw e;
  });
  return loading;
}

const OPTIONS = () => new faceapi.SsdMobilenetv1Options({ minConfidence: 0.6 });

// All faces in a video / img / canvas element -> [{ descriptor: number[128], box }]
export async function detectFaces(input) {
  const results = await faceapi.detectAllFaces(input, OPTIONS()).withFaceLandmarks().withFaceDescriptors();
  return results.map((r) => ({ descriptor: Array.from(r.descriptor), box: r.detection.box, score: r.detection.score, landmarks: r.landmarks.positions }));
}

// Profile-photo rules: a clear, front-facing, passport/ID-style portrait on a plain background.
// ponytail: pixel heuristics, not a "professional attire" classifier; tune these if good photos get rejected.
export const PORTRAIT_RULES = {
  minScore: 0.85,        // detector confidence
  minFaceFrac: 0.2,      // face width / image width (rejects full-body, distant, group-style shots)
  minFacePx: 90,         // face width in pixels (rejects tiny/low-res faces)
  maxYaw: 0.15,          // nose offset from eye centre, as a fraction of eye distance
  maxRollDeg: 10,        // head tilt
  minEyeOpen: 0.18,      // eye aspect ratio (closed / squinting eyes)
  maxMouthOpen: 0.35,    // inner-lip gap / mouth width (laughing, shouting, pulling faces)
  minSharpness: 40,      // Laplacian variance of the face at 128px (blur)
  minBright: 60, maxBright: 210, // mean face brightness
  maxBgStd: 35,          // brightness spread in the top corners of the crop (busy / outdoor backgrounds)
};

// Pure check on measured values -> first problem as a readable message, or null when the photo is fine
export function portraitProblem(m, r = PORTRAIT_RULES) {
  if (m.score < r.minScore || m.faceFrac < r.minFaceFrac || m.facePx < r.minFacePx)
    return 'Face is too small or unclear. Use a close-up head-and-shoulders photo.';
  if (m.yaw > r.maxYaw || m.rollDeg > r.maxRollDeg) return 'Face the camera straight on, with your head level.';
  if (m.eyeOpen < r.minEyeOpen) return 'Eyes must be open and clearly visible.';
  if (m.mouthOpen > r.maxMouthOpen) return 'Use a neutral expression or a closed-mouth smile.';
  if (m.sharpness < r.minSharpness) return 'Photo is blurry. Use a sharp, in-focus photo.';
  if (m.bright < r.minBright || m.bright > r.maxBright) return 'Photo is too dark or too bright. Use even, front lighting.';
  if (m.bgStd > r.maxBgStd) return 'Background is busy. Use a professional photo against a plain background.';
  return null;
}

// Dress check: CLIP zero-shot on the area below the face. Runs in the browser; the model (~90 MB)
// downloads from Hugging Face once, then the browser caches it. Photos never leave the device.
// ponytail: zero-shot CLIP, not a trained attire model; edit the labels or minFormal if it misjudges.
export const ATTIRE = {
  formal: ['a person wearing a formal business suit', 'a person wearing a blazer', 'a person wearing a formal collared shirt', 'a person wearing a uniform', 'a woman wearing a formal saree or salwar kameez'],
  casual: ['a person wearing a t-shirt', 'a person wearing a hoodie or sweatshirt', 'a person wearing a tank top or vest', 'a person wearing casual party clothes', 'a shirtless person'],
  minFormal: 0.5, // share of probability on the formal labels
};
export function attireProblem(results, a = ATTIRE) {
  const formal = results.filter((r) => a.formal.includes(r.label)).reduce((s, r) => s + r.score, 0);
  return formal < a.minFormal ? 'Casual clothing detected. Use a photo in professional attire (formal shirt, suit, blazer or uniform).' : null;
}
let clip;
async function checkAttire(src, box) {
  const top = box.y + box.height * 1.05; // from just below the chin
  const h = src.height - top;
  if (h < box.height * 0.5) return 'Show your shoulders and clothing. Use a head-and-shoulders photo, not a face-only close-up.';
  const w = Math.min(src.width, box.width * 3);
  const x = Math.min(Math.max(0, box.x + box.width / 2 - w / 2), src.width - w);
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(Math.min(h, box.height * 2));
  c.getContext('2d').drawImage(src, x, top, c.width, c.height, 0, 0, c.width, c.height);
  clip ||= import('@huggingface/transformers')
    .then(({ pipeline }) => pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32', { dtype: 'q8' }))
    .catch((e) => { clip = null; throw e; });
  const results = await (await clip)(c.toDataURL('image/jpeg', 0.9), [...ATTIRE.formal, ...ATTIRE.casual]);
  return attireProblem(results);
}

const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
function regionStats(canvas, x, y, w, h) {
  const { data } = canvas.getContext('2d').getImageData(x, y, w, h);
  let sum = 0, sq = 0;
  for (let i = 0; i < data.length; i += 4) { const v = luma(data, i); sum += v; sq += v * v; }
  const n = data.length / 4, mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}
function sharpness(source, box) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  c.getContext('2d').drawImage(source, box.x, box.y, box.width, box.height, 0, 0, 128, 128);
  const { data } = c.getContext('2d').getImageData(0, 0, 128, 128);
  const g = (x, y) => luma(data, (y * 128 + x) * 4);
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < 127; y++) for (let x = 1; x < 127; x++) {
    const v = 4 * g(x, y) - g(x - 1, y) - g(x + 1, y) - g(x, y - 1) - g(x, y + 1);
    sum += v; sq += v * v; n++;
  }
  return sq / n - (sum / n) ** 2;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const eyeOpen = (p, s) => (dist(p[s + 1], p[s + 5]) + dist(p[s + 2], p[s + 4])) / (2 * dist(p[s], p[s + 3]));

function measurePortrait(src, face, crop) {
  const { box, score, landmarks: p } = face;
  const eyeL = p[36], eyeR = p[45];
  const eyeMidX = (eyeL.x + eyeR.x) / 2, eyeDist = dist(eyeL, eyeR);
  const top = 50; // top-corner patches of the 320px avatar crop
  const bg = [regionStats(crop, 0, 0, top, top), regionStats(crop, 320 - top, 0, top, top)];
  const bx = Math.max(0, Math.round(box.x)), by = Math.max(0, Math.round(box.y));
  const bw = Math.max(1, Math.min(Math.round(box.width), src.width - bx)), bh = Math.max(1, Math.min(Math.round(box.height), src.height - by));
  return {
    score,
    faceFrac: box.width / src.width,
    facePx: box.width,
    yaw: Math.abs(p[30].x - eyeMidX) / eyeDist,
    rollDeg: Math.abs((Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x) * 180) / Math.PI),
    eyeOpen: Math.min(eyeOpen(p, 36), eyeOpen(p, 42)),
    mouthOpen: dist(p[62], p[66]) / dist(p[48], p[54]),
    sharpness: sharpness(src, { x: bx, y: by, width: bw, height: bh }),
    bright: regionStats(src, bx, by, bw, bh).mean,
    bgStd: Math.max(bg[0].std, bg[1].std),
  };
}

// Draw boxes (with optional labels) over a source element onto an overlay canvas
export function drawBoxes(canvas, source, faces) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  if (!w || !h) return;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = Math.max(2, w / 320);
  ctx.font = `${Math.max(14, w / 45)}px Inter, system-ui, sans-serif`;
  for (const f of faces) {
    const { x, y, width, height } = f.box;
    ctx.strokeStyle = f.color || '#22c55e';
    ctx.strokeRect(x, y, width, height);
    if (f.label) {
      const tw = ctx.measureText(f.label).width + 12;
      ctx.fillStyle = f.color || '#22c55e';
      ctx.fillRect(x, y - 26, tw, 26);
      ctx.fillStyle = '#fff';
      ctx.fillText(f.label, x + 6, y - 8);
    }
  }
}

// Profile photo -> { photo: 320px JPEG data URL cropped around the face, descriptors: [[128], ...] }.
// Throws a readable error unless the picture shows exactly one clear face.
export async function photoFromFile(file, { checkPortrait = true } = {}) {
  if (!/^image\/(jpeg|png|webp)$/.test(file?.type || '')) throw new Error('Choose a JPG, PNG or WebP photo');
  const [bitmap] = await Promise.all([createImageBitmap(file), loadFaceModels()]);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const src = document.createElement('canvas');
  src.width = Math.round(bitmap.width * scale);
  src.height = Math.round(bitmap.height * scale);
  src.getContext('2d').drawImage(bitmap, 0, 0, src.width, src.height);

  const faces = await detectFaces(src);
  if (faces.length === 0) throw new Error('No face found. Use a clear, front-facing photo.');
  if (faces.length > 1) throw new Error('More than one face in the photo. Use a photo of only this employee.');
  const [{ descriptor, box }] = faces;
  const crop = cropCanvas(src, box);
  const problem = checkPortrait && (portraitProblem(measurePortrait(src, faces[0], crop)) || (await checkAttire(src, box)));

  // Mirrored copy gives a second sample, which helps matching from slightly different camera angles
  const flip = document.createElement('canvas');
  flip.width = src.width;
  flip.height = src.height;
  const fctx = flip.getContext('2d');
  fctx.scale(-1, 1);
  fctx.drawImage(src, -src.width, 0);
  const mirrored = await detectFaces(flip);
  const descriptors = mirrored.length === 1 ? [descriptor, mirrored[0].descriptor] : [descriptor];

  const result = { photo: crop.toDataURL('image/jpeg', 0.85), descriptors }; // square crop around the face for the avatar
  // Quality/dress problems carry the usable result so an admin can still choose to keep the photo
  if (problem) throw Object.assign(new Error(problem), { result });
  return result;
}

// Square 320px JPEG around a detected face box, cut from a video / image / canvas source
export const faceCrop = (source, box) => cropCanvas(source, box).toDataURL('image/jpeg', 0.85);

function cropCanvas(source, box) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  const side = Math.min(Math.max(box.width, box.height) * 1.8, w, h);
  const cx = Math.min(Math.max(box.x + box.width / 2 - side / 2, 0), w - side);
  const cy = Math.min(Math.max(box.y + box.height / 2 - side / 2 - box.height * 0.1, 0), h - side);
  const out = document.createElement('canvas');
  out.width = out.height = 320;
  out.getContext('2d').drawImage(source, cx, cy, side, side, 0, 0, 320, 320);
  return out;
}

// Saved photo (data URL or same-origin URL) -> same result as photoFromFile.
// Not re-checked as a portrait: it was already accepted when uploaded.
export async function photoFromUrl(url) {
  const blob = await fetch(url).then((r) => r.blob());
  return photoFromFile(new File([blob], 'photo', { type: blob.type }), { checkPortrait: false });
}
