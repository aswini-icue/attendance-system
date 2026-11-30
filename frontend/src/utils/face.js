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
  return results.map((r) => ({ descriptor: Array.from(r.descriptor), box: r.detection.box, score: r.detection.score }));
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
export async function photoFromFile(file) {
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

  // Mirrored copy gives a second sample, which helps matching from slightly different camera angles
  const flip = document.createElement('canvas');
  flip.width = src.width;
  flip.height = src.height;
  const fctx = flip.getContext('2d');
  fctx.scale(-1, 1);
  fctx.drawImage(src, -src.width, 0);
  const mirrored = await detectFaces(flip);
  const descriptors = mirrored.length === 1 ? [descriptor, mirrored[0].descriptor] : [descriptor];

  return { photo: faceCrop(src, box), descriptors }; // square crop around the face for the avatar
}

// Square 320px JPEG around a detected face box, cut from a video / image / canvas source
export function faceCrop(source, box) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  const side = Math.min(Math.max(box.width, box.height) * 1.8, w, h);
  const cx = Math.min(Math.max(box.x + box.width / 2 - side / 2, 0), w - side);
  const cy = Math.min(Math.max(box.y + box.height / 2 - side / 2 - box.height * 0.1, 0), h - side);
  const out = document.createElement('canvas');
  out.width = out.height = 320;
  out.getContext('2d').drawImage(source, cx, cy, side, side, 0, 0, 320, 320);
  return out.toDataURL('image/jpeg', 0.85);
}

// Saved photo (data URL or same-origin URL) -> same result as photoFromFile
export async function photoFromUrl(url) {
  const blob = await fetch(url).then((r) => r.blob());
  return photoFromFile(new File([blob], 'photo', { type: blob.type }));
}
