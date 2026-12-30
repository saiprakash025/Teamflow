import { useState } from 'react';
import { usersApi, projectsApi } from '../api/endpoints';
import { useToast } from '../context/ToastContext';
import { clickable } from '../utils/clickable';

export default function MembersModal({ project, isAdmin, onClose, onUpdated }) {
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [role, setRole] = useState('member');
  const [saving, setSaving] = useState(false);

  async function search(q) {
    setQuery(q);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const res = await usersApi.search(q);
    setResults(res.data);
  }

  async function removeMember(userId) {
    setSaving(true);
    try {
      const nextMembers = project.members
        .map((m) => ({ user: m.user?._id || m.user, role: m.role }))
        .filter((m) => m.user !== userId);
      await projectsApi.setMembers(project._id, nextMembers);
      showToast('Member removed', 'success');
      onUpdated();
    } catch (err) {
      showToast(err.response?.data?.message || 'Unable to remove member', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function addMember(user) {
    setSaving(true);
    try {
      const currentMembers = project.members.map((m) => ({
        user: m.user._id || m.user,
        role: m.role,
      }));
      const already = currentMembers.some((m) => m.user === user._id);
      const nextMembers = already
        ? currentMembers.map((m) => (m.user === user._id ? { ...m, role } : m))
        : [...currentMembers, { user: user._id, role }];

      await projectsApi.setMembers(project._id, nextMembers);
      showToast('Members updated', 'success');
      setQuery('');
      setResults([]);
      onUpdated();
    } catch (err) {
      showToast(err.response?.data?.message || 'Unable to update members', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Members</h3>

        {project.members.map((m) => (
          <div key={m.user._id || m.user} className="reviewer-row">
            <span>{m.user.name || m.user}</span>
            <span>
              <span className="role-badge">{m.role}</span>
              {isAdmin && (m.user._id || m.user) !== (project.owner._id || project.owner) && (
                <button
                  className="btn btn-sm btn-danger"
                  style={{ marginLeft: 8 }}
                  disabled={saving}
                  onClick={() => removeMember(m.user._id || m.user)}
                >
                  Remove
                </button>
              )}
            </span>
          </div>
        ))}

        {isAdmin && (
          <div style={{ marginTop: 16 }}>
            <div className="form-row">
              <div className="form-group autocomplete-wrapper" style={{ flex: 2 }}>
                <label>Add member</label>
                <input value={query} onChange={(e) => search(e.target.value)} placeholder="Colleague name, or a full email" />
                {results.length > 0 && (
                  <div className="autocomplete-list">
                    {results.map((u) => (
                      <div key={u._id} className="autocomplete-item" {...clickable(() => addMember(u))}>
                        {u.name}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="form-group">
                <label>Role</label>
                <select value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="viewer">Viewer</option>
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            </div>
            {saving && <p className="disabled-note">Saving…</p>}
          </div>
        )}

        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
