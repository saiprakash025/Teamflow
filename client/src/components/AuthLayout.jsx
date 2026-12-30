// Centred log in / register card with small board illustrations in the corners.
function MiniBoard({ side }) {
  return (
    <div className={`mini-board ${side}`} aria-hidden="true">
      {[[2, 3], [3, 1], [1, 2]].map((cards, column) => (
        <div className="mini-column" key={column}>
          <b />
          {cards.map((size, i) => (
            <i key={i} style={{ height: 14 + size * 8 }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export default function AuthLayout({ children }) {
  return (
    <div className="auth-screen">
      <div className="auth-brand">
        <span className="logo-mark" aria-hidden="true" />
        TeamFlow
      </div>
      <p className="auth-tagline">Plan work. Ship it together.</p>
      {children}
      <MiniBoard side="left" />
      <MiniBoard side="right" />
    </div>
  );
}
