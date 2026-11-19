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
