const COLORS = ['#0c66e4', '#1f845a', '#ae4787', '#c25100', '#5e4db2', '#206a83'];

function initials(name) {
  return (name || '?')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

// The same name always gets the same colour.
export default function Avatar({ name }) {
  const hash = [...(name || '?')].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return (
    <span className="assignee-avatar" title={name} style={{ background: COLORS[hash % COLORS.length] }}>
      {initials(name)}
    </span>
  );
}
