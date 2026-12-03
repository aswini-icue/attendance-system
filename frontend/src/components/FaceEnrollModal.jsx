import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, Trash2, ImageUp, UserSquare } from 'lucide-react';
import api, { errMsg } from '../api/client';
import { Modal } from './UI';
import { detectFaces, drawBoxes, loadFaceModels, photoFromFile, photoFromUrl, faceCrop } from '../utils/face';

const SAMPLES = 5;
const MAX_SAMPLES = 10; // backend limit

// Captures several face samples of one employee from this device's camera and saves them
export default function FaceEnrollModal({ employee, onClose, onSaved }) {
  const video = useRef(null);
  const overlay = useRef(null);
  const [status, setStatus] = useState('Loading face models…');
  const [samples, setSamples] = useState([]);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(''); // face picture saved as the profile photo
  const [fromPhoto, setFromPhoto] = useState(false); // a photo gives 1-2 good samples, so 3 aren't required

  useEffect(() => {
    let stream;
    let stopped = false;
    (async () => {
      try {
        await loadFaceModels();
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        await video.current.play();
        setStatus('Look at the camera, then press Capture. Turn your head slightly between samples.');
      } catch (e) {
        setStatus(e.name === 'NotAllowedError' ? 'Camera permission was denied.' : `Camera / model error: ${e.message}`);
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const capture = async () => {
    setBusy(true);
    try {
      const faces = await detectFaces(video.current);
      drawBoxes(overlay.current, video.current, faces);
      if (faces.length !== 1) return toast.error(faces.length ? 'Only one face should be in view' : 'No face found. Move closer, face the light.');
      setSamples((s) => [...s, faces[0].descriptor]);
      setPhoto((p) => p || faceCrop(video.current, faces[0].box)); // first clear capture
    } finally {
      setBusy(false);
    }
  };

  // Saved profile photo or an uploaded picture -> face samples (must show exactly one face)
  const addFromPhoto = async (getFaces, keepPhoto = false) => {
    setBusy(true);
    try {
      const { descriptors, photo: pic } = await getFaces();
      if (!keepPhoto) setPhoto(pic);
      setSamples((s) => [...s, ...descriptors].slice(0, MAX_SAMPLES));
      setFromPhoto(true);
      toast.success('Face taken from the photo');
    } catch (e) {
      toast.error(e.message || 'Could not read the photo');
    } finally {
      setBusy(false);
    }
  };

  const pickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) addFromPhoto(() => photoFromFile(file));
  };

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/employees/${employee._id}/face`, { descriptors: samples, ...(photo && { photo }) });
      toast.success(`Face enrolled for ${employee.name}`);
      onSaved(data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const { data } = await api.delete(`/employees/${employee._id}/face`);
      toast.success('Face data removed');
      onSaved(data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={`Face enrolment · ${employee.name}`}
      onClose={onClose}
      width={720}
      footer={
        <>
          {employee.hasFace && (
            <button className="btn btn-ghost danger-text" onClick={remove} disabled={busy} style={{ marginRight: 'auto' }}>
              <Trash2 size={15} /> Remove face data
            </button>
          )}
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy || samples.length < (fromPhoto ? 1 : 3)}>
            Save {samples.length} sample{samples.length === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        {status}
      </p>
      <div className="face-stage">
        <video ref={video} muted playsInline />
        <canvas ref={overlay} />
      </div>
      <div className="face-enroll-bar">
        <span className="muted small">
          {employee.hasFace ? 'Already enrolled. Saving replaces the old samples. ' : ''}Capture at least 3 samples (up to {SAMPLES}), or use a photo.
        </span>
        <div className="face-enroll-actions">
          {employee.photo && (
            <button className="btn btn-outline" onClick={() => addFromPhoto(() => photoFromUrl(employee.photo), true)} disabled={busy || samples.length >= MAX_SAMPLES}>
              <UserSquare size={16} /> Use saved photo
            </button>
          )}
          <label className={`btn btn-outline${busy || samples.length >= MAX_SAMPLES ? ' disabled' : ''}`}>
            <ImageUp size={16} /> Upload photo
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickFile} disabled={busy || samples.length >= MAX_SAMPLES} />
          </label>
          <button className="btn btn-outline" onClick={capture} disabled={busy || samples.length >= SAMPLES}>
            <Camera size={16} /> Capture ({samples.length})
          </button>
        </div>
      </div>
    </Modal>
  );
}
