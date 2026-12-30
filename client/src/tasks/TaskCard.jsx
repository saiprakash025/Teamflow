import { clickable } from '../utils/clickable';
import { formatDay } from '../utils/dates';

function initials(name) {
  if (!name) return '?';
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function TaskCard({ task, onClick, draggable, onDragStart, onMove }) {
  return (
    <div
      className="task-card card"
      {...clickable(onClick)}
      draggable={draggable}
      onDragStart={onDragStart}
    >
      <div className="task-title">{task.title}</div>
      <div className="task-meta">
        <span className={`priority-badge priority-${task.priority}`}>{task.priority}</span>
        {task.dueDate && <span>{formatDay(task.dueDate)}</span>}
        {task.assignee && (
          <span className="assignee-avatar" title={task.assignee.name}>
            {initials(task.assignee.name)}
          </span>
        )}
      </div>
      {onMove && (
        // Alternative to drag and drop for touch screens and keyboards.
        <select
          aria-label={`Move "${task.title}" to`}
          value={task.status}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onMove(e.target.value)}
          style={{ marginTop: 8, width: '100%', fontSize: 12 }}
        >
          <option value="todo">To Do</option>
          <option value="in_progress">In Progress</option>
          <option value="done">Done</option>
        </select>
      )}
    </div>
  );
}
