import { clickable } from '../utils/clickable';
import { dayKey, formatDay, localDay } from '../utils/dates';
import Avatar from '../components/Avatar';

export default function TaskCard({ task, onClick, draggable, onDragStart, onMove }) {
  const overdue = task.status !== 'done' && task.dueDate && dayKey(task.dueDate) < localDay();

  return (
    <div
      className={`task-card card strip-${task.priority}`}
      {...clickable(onClick)}
      draggable={draggable}
      onDragStart={(e) => {
        onDragStart(e);
        // added after the browser has taken its drag image
        const card = e.currentTarget;
        setTimeout(() => card.classList.add('dragging'));
      }}
      onDragEnd={(e) => e.currentTarget.classList.remove('dragging')}
    >
      <div className="task-title">{task.title}</div>
      <div className="task-meta">
        <span className={`priority-badge priority-${task.priority}`}>{task.priority}</span>
        {task.dueDate && <span className={overdue ? 'due overdue' : 'due'}>{formatDay(task.dueDate)}</span>}
        {task.assignee && <Avatar name={task.assignee.name} />}
      </div>
      {onMove && (
        // Alternative to drag and drop for touch screens and keyboards.
        <select
          className="task-move"
          aria-label={`Move "${task.title}" to`}
          value={task.status}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onMove(e.target.value)}
        >
          <option value="todo">To Do</option>
          <option value="in_progress">In Progress</option>
          <option value="done">Done</option>
        </select>
      )}
    </div>
  );
}
