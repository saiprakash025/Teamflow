import { useRef, useState } from 'react';
import { clickable } from '../utils/clickable';
import { uploadsApi } from '../api/endpoints';
import { useToast } from '../context/ToastContext';

export default function AttachmentUploader({ attachments, onChange, canEdit = true }) {
  const inputRef = useRef(null);
  const { showToast } = useToast();
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(null);

  async function handleFiles(files) {
    const file = files[0];
    if (!file) return;

    setProgress(0);
    try {
      const res = await uploadsApi.upload(file, setProgress);
      onChange([...(attachments || []), { url: res.data.url, name: res.data.filename }]);
      showToast('File uploaded', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Upload failed', 'error');
    } finally {
      setProgress(null);
    }
  }

  async function download(attachment) {
    try {
      const res = await uploadsApi.download(attachment.url);
      const url = window.URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.name;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      showToast('Unable to download file', 'error');
    }
  }

  function removeAttachment(index) {
    const next = [...attachments];
    next.splice(index, 1);
    onChange(next);
  }

  return (
    <div>
      {canEdit && (
        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          {...clickable(() => inputRef.current.click())}
        >
          Drag a file here, or click to browse
          <input
            ref={inputRef}
            type="file"
            style={{ display: 'none' }}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>
      )}
      {!canEdit && (!attachments || attachments.length === 0) && (
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No attachments.</div>
      )}

      {progress !== null && (
        <div className="progress-bar">
          <div className="progress-bar-fill" style={{ width: `${progress}%` }} />
        </div>
      )}

      {(attachments || []).map((a, i) => (
        <div key={i} className="attachment-row">
          <span>{a.name}</span>
          <span>
            <button className="btn btn-sm" onClick={() => download(a)}>
              Download
            </button>
            {canEdit && (
              <button className="btn btn-sm btn-danger" style={{ marginLeft: 6 }} onClick={() => removeAttachment(i)}>
                Delete
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
