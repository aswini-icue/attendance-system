import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, Trash2 } from 'lucide-react';
import api, { errMsg } from '../api/client';
import { Modal } from './UI';
import { detectFaces, drawBoxes, loadFaceModels } from '../utils/face';

const SAMPLES = 5;

// Captures several face samples of one employee from this device's camera and saves them
export default function FaceEnrollModal({ employee, onClose, onSaved }) {
  const video = useRef(null);
  const overlay = useRef(null);
  const [status, setStatus] = useState('Loading face models…');
  const [samples, setSamples] = useState([]);
  const [busy, setBusy] = useState(false);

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
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/employees/${employee._id}/face`, { descriptors: samples });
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
          <button className="btn btn-primary" onClick={save} disabled={busy || samples.length < 3}>
            Save {samples.length}/{SAMPLES} samples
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
          {employee.hasFace ? 'Already enrolled. Saving replaces the old samples. ' : ''}Capture at least 3 samples (up to {SAMPLES}).
        </span>
        <button className="btn btn-outline" onClick={capture} disabled={busy || samples.length >= SAMPLES}>
          <Camera size={16} /> Capture ({samples.length})
        </button>
      </div>
    </Modal>
  );
}
