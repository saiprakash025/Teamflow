// Props that make a non-button element work with the keyboard as well as the mouse.
export function clickable(action) {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: action,
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        action(e);
      }
    },
  };
}
