import { Link, useMatch, useNavigate } from 'react-router-dom';
import { preferencesApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';
import NotificationBell from '../notifications/NotificationBell';

export default function Navbar() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const projectId = useMatch('/projects/:id')?.params.id;

  function changeTheme() {
    toggleTheme();
    if (projectId) {
      // Remember the choice for this project; failing to save is not fatal.
      preferencesApi.set(projectId, { theme: theme === 'light' ? 'dark' : 'light' }).catch(() => {});
    }
  }

  if (!user) return null;

  return (
    <div className="navbar">
      <div className="navbar-left">
        <Link to="/dashboard" className="navbar-brand">
          <span className="logo-mark" aria-hidden="true" />
          TeamFlow
        </Link>
      </div>
      <div className="navbar-right">
        <button className="btn-icon" title="Toggle theme" onClick={changeTheme}>
          {theme === 'light' ? '🌙' : '☀️'}
        </button>
        <NotificationBell />
        <Avatar name={user.name} />
        <span className="navbar-name">{user.name}</span>
        <button
          className="btn btn-sm"
          onClick={() => {
            logout();
            navigate('/login');
          }}
        >
          Log out
        </button>
      </div>
    </div>
  );
}
