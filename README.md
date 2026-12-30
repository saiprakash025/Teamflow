# TeamFlow

TeamFlow is a full-stack project management application that brings task planning, task dependencies, root cause analysis (RCA) reviews, notifications and reporting into one place. It was built as a systems engineering assignment.

Small teams often track work in one tool and write incident reviews somewhere else. TeamFlow links each RCA to the task it investigates, blocks tasks from being completed while dependencies or subtasks are open, and enforces permissions on the server.

**Who it is for:** small software, operations and project teams that need a task board together with a lightweight incident review process.

## Contents

- [Live Demo](#live-demo)
- [Features](#features)
- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [Local Setup](#local-setup)
- [Environment Variables](#environment-variables)
- [Application Workflow](#application-workflow)
- [API Documentation](#api-documentation)
- [Database Design](#database-design)
- [Authentication and Security](#authentication-and-security)
- [Testing](#testing)
- [Deployment](#deployment)
- [Limitations and Future Improvements](#limitations-and-future-improvements)
- [Author and License](#author-and-license)

## Live Demo

| Resource | Link |
|---|---|
| Frontend | https://teamflow-sigma-silk.vercel.app |
| Backend API | https://teamflow-gort.onrender.com ([health check](https://teamflow-gort.onrender.com/health)) |
| Demo video | https://www.loom.com/share/d087f24006de4352a2982c79f46443c8 |

## Features

### Accounts and access
- **Registration and login.** Email and password accounts. A successful login returns a JWT, and the session is restored on reload.
- **Protected pages.** The dashboard and project pages require a signed-in user.
- **Project roles.** Each project has an owner and members with the `admin`, `member` or `viewer` role.

| Action | Owner | Project admin | Member | Viewer |
|---|:---:|:---:|:---:|:---:|
| View project, tasks, reports and activity | Yes | Yes | Yes | Yes |
| Comment on tasks | Yes | Yes | Yes | Yes |
| Create, edit and delete tasks | Yes | Yes | Yes | No |
| Create an RCA | Yes | Yes | Yes | No |
| Manage members | Yes | Yes | No | No |
| Update or delete the project | Yes | No | No | No |

A separate global `admin` role can override RCA reviews. It cannot be chosen at registration.

### Projects and members
- **Dashboard.** Lists your projects with progress bars, member avatars, your role, and counts of open, overdue and completed tasks.
- **Project creation and deletion.** Deleting a project also removes its tasks and their RCAs.
- **Adding members.** Search for a colleague by name, or for any registered user by their exact email address, then choose a role. No invitation email is sent.

### Tasks
- **Task details.** Title, description, status (To Do, In Progress, Done), priority (Low, Medium, High), due date and one assignee.
- **Three views.** A Kanban board with drag and drop (plus a status menu on each card), a sortable list, and a monthly calendar.
- **Search and filters.** The list view searches by title, filters by priority, "assigned to me" and "open only", and shows 10 tasks per page.
- **Subtasks.** A task can have a parent task in the same project.
- **Dependencies.** Mark a task as blocked by, or blocking, another task. Circular dependencies are rejected.
- **Completion rules.** A task cannot move to Done while a blocker or subtask is still open.
- **Cross-project links.** Show one task on another project's board without copying it. Access through a link is read-only.
- **Workload warning.** Creating a task warns you if the assignee then has more than 8 open tasks.
- **CSV export.** Exports the project's tasks using the list view's search and filters.

### Collaboration
- **Comments.** Threaded replies on tasks and RCAs, with `@mention` autocomplete.
- **Attachments.** Drag-and-drop upload with a progress bar, up to 10 MB per file, on tasks and RCAs.
- **Activity history.** Records task and RCA actions, shown per project and per task.

### Root cause analysis
- **Structured report.** Timeline, contributing factors, corrective actions and preventive measures.
- **Review workflow.** Save a draft, submit it to one or more reviewers, and collect a decision with a required comment from each.
- **Outcomes.** When every reviewer approves, the RCA is marked reviewed. Any rejection returns it to draft for changes.
- **Admin override.** A global admin can reassign reviewers or force-close an RCA.

### Notifications and reports
- **In-app notifications** for task assignment, status changes, mentions, RCA submissions, review decisions and overrides. The frontend checks for new ones every 30 seconds.
- **Email placeholder.** Email messages are written to the server log. Nothing is actually sent.
- **Project reports.** Completion rate, open and overdue tasks, RCA count, project health, weekly completions over 8 weeks and open tasks per assignee.
- **Preferences.** Board view and light or dark theme are saved per user for each project.

## Technology Stack

### Frontend
| Area | Technology |
|---|---|
| Framework | React 18 |
| Build tool | Vite |
| Routing | React Router 7 |
| State management | React Context (authentication, theme, toasts) and local component state |
| HTTP client | Axios |
| Styling | Plain CSS with custom properties; no UI component library |

### Backend
| Area | Technology |
|---|---|
| Runtime | Node.js |
| Framework | Express 5 (REST API) |
| Database and ODM | MongoDB with Mongoose |
| Authentication | `jsonwebtoken` and `bcryptjs` |
| File uploads | Multer, stored in MongoDB GridFS |
| Rate limiting | `express-rate-limit` |
| Validation | Mongoose schemas and route-level checks |
| Events | Node.js `EventEmitter` for notifications |

### Hosting and tools
Vercel (frontend), Render (backend), MongoDB Atlas (database), Git and GitHub, `nodemon`, and the Node.js built-in test runner.

## System Architecture

```mermaid
flowchart LR
    U[Browser] --> C["React app (Vite build on Vercel)"]
    C -- "REST over HTTPS with JWT" --> A["Express API (Render)"]
    A --> P[Auth, permissions and rate limits]
    P --> R[Route handlers]
    R --> D[("MongoDB Atlas")]
    R --> G[("GridFS attachments")]
    R -- "notify event" --> E[In-process event bus]
    E --> D
    E --> L[Email stub in server log]
    C -. "polls notifications every 30 s" .-> A
```

**Authentication flow**

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant D as MongoDB
    B->>A: POST /api/auth/login
    A->>D: Find user by email
    A->>A: Compare password with bcrypt hash
    A-->>B: Access token and user
    B->>B: Store token in localStorage
    B->>A: Request with Bearer token
    A->>A: Verify token
    A->>D: Read user's current role
    A-->>B: Response if permitted
```

- **API communication.** A shared Axios client attaches the token to each request and signs the user out on a `401` response.
- **Database access.** Route handlers use Mongoose models. The role is read from the database on each request, so demoting or deleting an account takes effect immediately.
- **Task workflow.** The API checks project permissions, applies dependency and subtask rules, saves the task, records activity and emits notifications.
- **RCA workflow.** `draft` to `submitted` to `reviewed`, with a rejection returning the report to `draft`.
- **Notification flow.** A route emits an event, the listener saves a notification, and the browser picks it up on its next poll. An identical repeat of the latest notification of the same type and item within 10 minutes is skipped.
- **Real-time communication.** There are no WebSockets. Updates arrive through polling or when data is reloaded.

## Project Structure

```text
.
├── client/
│   ├── src/
│   │   ├── api/             # Axios client and endpoint functions
│   │   ├── components/      # Navbar, route guard and shared UI
│   │   ├── context/         # Auth, theme and toast providers
│   │   ├── notifications/   # Notification bell and panel
│   │   ├── pages/           # Login, register, dashboard, project modal
│   │   ├── project/         # Board, list, calendar, members, reports, activity
│   │   ├── rca/             # RCA form, review and override
│   │   ├── styles/          # Global CSS and themes
│   │   ├── tasks/           # Task drawer, form, comments, files, dependencies
│   │   ├── utils/           # Date and keyboard helpers
│   │   ├── App.jsx          # Routes
│   │   └── main.jsx         # Entry point
│   ├── vercel.json          # Single-page app rewrite
│   └── vite.config.js
├── server/
│   ├── src/
│   │   ├── events/          # Notification event bus
│   │   ├── middleware/      # Authentication and rate limiting
│   │   ├── models/          # Mongoose schemas
│   │   ├── routes/          # REST endpoints
│   │   ├── scripts/         # Seed and data check scripts
│   │   ├── utils/           # Permissions, dependencies, cleanup, database
│   │   ├── app.js           # Express configuration
│   │   └── index.js         # Server startup
│   └── test/                # API tests
├── docs/                    # Database schema and design document
└── README.md
```

## Local Setup

### Prerequisites
- Node.js 22.12 or later and npm
- A MongoDB database (local or Atlas)
- Git

### 1. Clone the repository

```bash
git clone https://github.com/saiprakash025/Teamflow.git teamflow
cd teamflow
```

### 2. Start the backend

```bash
cd server
npm install
cp .env.example .env   # set MONGO_URI and JWT_SECRET
npm run dev            # http://localhost:5000
```

On Windows Command Prompt, use `copy` instead of `cp`. Use `npm start` to run without automatic reload.

### 3. Start the frontend

In a second terminal, from the repository root:

```bash
cd client
npm install
cp .env.example .env
npm run dev            # http://localhost:5173
```

### 4. Open the application

Visit http://localhost:5173 and register an account.

### Optional: seed test accounts

Set `SEED_PASSWORD` (6 characters or more) in `server/.env`, then run this from `server/`:

```bash
npm run seed
```

| Email | Global role |
|---|---|
| `sai@test.com` | member |
| `rahul@test.com` | member |
| `priya@test.com` | member |
| `admin@test.com` | admin (created only if `SEED_ADMIN_PASSWORD` has 12 or more characters) |

No passwords are published. Project roles are assigned separately in each project.

## Environment Variables

### `server/.env`
| Variable | Purpose | Required | Example or default |
|---|---|---|---|
| `MONGO_URI` | MongoDB connection string, including the database name | Yes | `mongodb://127.0.0.1:27017/teamflow` |
| `JWT_SECRET` | Token signing secret | Yes | `<long-random-string>` |
| `PORT` | API port | No | `5000` |
| `JWT_EXPIRES_IN` | Token lifetime | No | `8h` |
| `CLIENT_URL` | Allowed CORS origin | In production | `http://localhost:5173` |
| `TRUST_PROXY` | Number of reverse proxies in front of the API | No | `1` on Render, otherwise `0` |
| `API_RATE_LIMIT` | API requests per 15 minutes | No | `1500` |
| `LOGIN_RATE_LIMIT` | Failed logins per 15 minutes | No | `10` |
| `REGISTER_RATE_LIMIT` | Registrations per 15 minutes | No | `20` |
| `SEED_PASSWORD` | Password for seeded members | Only for seeding | `<your-password>` |
| `SEED_ADMIN_PASSWORD` | Password for the seeded admin | No | `<your-admin-password>` |

`RENDER` is provided by the hosting platform and does not need to be set. `TEST_MONGO_URI` is used only by the tests.

### `client/.env`
| Variable | Purpose | Required | Example or default |
|---|---|---|---|
| `VITE_API_URL` | API base URL, including `/api` | In production | `http://localhost:5000/api` |

Never commit `.env` files. Variables prefixed with `VITE_` are visible in the browser, so do not put secrets in them.

## Application Workflow

1. **Register or log in.** New accounts start with the global `member` role.
2. **Open the dashboard** to see your projects and task counts.
3. **Create a project**, or open one you have been added to.
4. **Add teammates** from the Members window and choose their roles.
5. **Create tasks** with a priority, due date and assignee.
6. **Plan the work** by adding subtasks and dependencies.
7. **Update status** by dragging cards or using the status menu.
8. **Collaborate** with comments, mentions and attachments.
9. **Check notifications** from the bell in the navigation bar.
10. **Investigate problems** in the RCA tab and send reports for review.
11. **Monitor progress** in the Reports and Activity tabs.

## API Documentation

The base path is `/api`. All endpoints except register and login require:

```http
Authorization: Bearer <access-token>
```

Request bodies are JSON unless stated otherwise. A `?` marks an optional field. Errors return `{ "message": "..." }`, and some include a `reason` code.

### Authentication and users

| Method and endpoint | Description | Input | Success response |
|---|---|---|---|
| `POST /api/auth/register` | Create an account (public) | `name`, `email`, `password` (6 to 72 characters) | `201` `{ message, user }` |
| `POST /api/auth/login` | Log in (public) | `email`, `password` | `{ accessToken, user }` |
| `GET /api/me` | Current user | None | `{ user }` |
| `GET /api/users` | Search users | Query: `search?` | Array of `{ _id, name, email }`, limited to colleagues plus an exact email match; global admins can search everyone |

### Projects

| Method and endpoint | Description | Input | Success response |
|---|---|---|---|
| `GET /api/projects` | List your projects | None | Array of projects |
| `POST /api/projects` | Create a project | `name`, `description?`, `members?` as `[{ user, role }]`, `viewPreference?` | `201` project |
| `GET /api/projects/:id` | Project details (owner or member) | Path: `id` | Project with owner and members |
| `PUT /api/projects/:id` | Update a project (owner) | `name?`, `description?`, `members?`, `viewPreference?` | Project |
| `DELETE /api/projects/:id` | Delete a project (owner) | Path: `id` | `{ message }` |
| `PUT /api/projects/:id/members` | Replace member list (owner, project admin or global admin) | `members` as `[{ user, role }]` | Project |

### Tasks

| Method and endpoint | Description | Input | Success response |
|---|---|---|---|
| `GET /api/tasks` | List accessible tasks | Query: `project?`, `status?`, `assignee?`, `page?`, `limit?` (max 200) | Array of tasks, with `X-Total-Count` header |
| `POST /api/tasks` | Create a task | `title`, `project`, `description?`, `status?`, `priority?`, `assignee?`, `dueDate?`, `parent?`, `attachments?` | `201` `{ task, warning }` |
| `GET /api/tasks/:id` | Task details | Path: `id` | Task with dependencies, comments and permission flags |
| `PUT /api/tasks/:id` | Update a task | Any create field except `project` | Task details |
| `DELETE /api/tasks/:id` | Delete a task | Path: `id` | `{ message }` |
| `GET /api/tasks/:id/subtasks` | List subtasks | Path: `id` | Array of tasks |
| `GET /api/tasks/:id/relations` | List dependency records | Path: `id` | Array of relations |
| `POST /api/tasks/:id/dependencies` | Add a dependency | `blockedBy?` or `blocks?` (task IDs) | `{ task, warning }` |
| `DELETE /api/tasks/:id/dependencies/:otherId` | Remove a dependency | Query: `type` = `blockedBy` or `blocks` | `{ task }` |
| `POST /api/tasks/:id/comments` | Add a comment | `body`, `parentComment?`, `mentions?` (user IDs) | `201` comment |

Moving a task to `done` can fail with `OPEN_BLOCKERS` or `OPEN_SUBTASKS`. Adding a loop fails with `CIRCULAR_DEPENDENCY`.

### Cross-project links

| Method and endpoint | Description | Input | Success response |
|---|---|---|---|
| `GET /api/project-task-links` | Projects a task is linked to | Query: `task` | Array of links |
| `POST /api/project-task-links` | Link a task (edit rights on both projects) | `projectId`, `taskId` | `201` link, or `200` if it exists |
| `DELETE /api/project-task-links/:id` | Remove a link | Path: `id` | `{ message }` |

### Root cause analysis

| Method and endpoint | Description | Input | Success response |
|---|---|---|---|
| `GET /api/rca` | List RCAs in your projects | Query: `project?` | Array of RCAs |
| `POST /api/rca` | Create an RCA | `task`, `title`, `timeline?`, `contributingFactors?`, `correctiveActions?`, `preventiveMeasures?`, `reviewers?`, `submit?` | `201` RCA |
| `GET /api/rca/:id` | RCA details | Path: `id` | RCA with reviews and comments |
| `PUT /api/rca/:id` | Edit or submit a draft (owner), or review (reviewer) | Draft fields, `reviewers?`, `attachments?`, `submit?`; or `reviewDecision: { decision, comment }` | RCA |
| `POST /api/rca/:id/override` | Override (global admin) | `newReviewers?`, `forceClose?`, `reason?` | `{ rca, override }` |
| `POST /api/rca/:id/comments` | Add a comment | `body`, `parentComment?`, `mentions?` | `201` comment |

`decision` is `approved` or `rejected`.

### Notifications, activity, reports and preferences

| Method and endpoint | Description | Input | Success response |
|---|---|---|---|
| `GET /api/notifications` | List notifications | Query: `page?`, `limit?` (default 50, max 100) | Array, with `X-Unread-Count` header |
| `PUT /api/notifications/:id/read` | Mark one as read | Path: `id` | Notification |
| `PUT /api/notifications/read-all` | Mark all as read | None | `{ message }` |
| `GET /api/activity` | Activity history (latest 200) | Query: `project`, or `entityType` and `entityId` | Array of log entries |
| `GET /api/analytics/summary` | Report metrics | Query: `project?`, `today?` (`YYYY-MM-DD`) | Counts, rates, health, workload, velocity and RCA status |
| `GET /api/analytics/export` | Export tasks | Query: `project?`, `status?`, `assignee?`, `priority?`, `search?`, `assignedToMe?`, `openOnly?` | CSV file |
| `GET /api/preferences/:projectId` | Get your preferences | Path: `projectId` | `{ viewPreference, theme }` |
| `PUT /api/preferences/:projectId` | Save your preferences | `viewPreference?`, `theme?` | `{ viewPreference, theme }` |

### Files and status

| Method and endpoint | Description | Input | Success response |
|---|---|---|---|
| `POST /api/uploads` | Upload a file | `multipart/form-data` field `file` | `201` `{ filename, url, size, mimeType }` |
| `GET /api/uploads/:filename` | Download a file you can access | Path: `filename` | File download |
| `GET /health` | Health check (public) | None | `{ status, timestamp }` |
| `GET /` | API status (public) | None | `{ status }` |

## Database Design

```mermaid
erDiagram
    USER ||--o{ PROJECT : owns
    USER }o--o{ PROJECT : "member of"
    PROJECT ||--o{ TASK : contains
    USER |o--o{ TASK : "assigned to"
    TASK |o--o{ TASK : "parent of"
    TASK }o--o{ TASK : blocks
    TASK ||--o{ TASK_RELATION : has
    PROJECT ||--o{ PROJECT_TASK_LINK : receives
    TASK ||--o{ PROJECT_TASK_LINK : "linked through"
    TASK ||--o{ RCA : "investigated by"
    USER ||--o{ RCA : owns
    USER }o--o{ RCA : reviews
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ ACTIVITY_LOG : performs
    USER ||--o{ PROJECT_PREFERENCE : saves
    PROJECT ||--o{ PROJECT_PREFERENCE : has
    USER ||--o{ UPLOAD : uploads
```

| Model | Important fields | Indexes beyond `_id` |
|---|---|---|
| User | `name`, `email`, `passwordHash`, `role`, `emailOptOut` | Unique `email` |
| Project | `name`, `description`, `owner`, `members[]`, `viewPreference` | None |
| Task | `title`, `status`, `priority`, `assignee`, `dueDate`, `completedAt`, `project`, `parent`, `blockedBy[]`, `blocks[]`, `comments[]`, `attachments[]`, `mentions[]` | `project + status`, `assignee + status`, `parent`, `blockedBy`, `blocks` |
| TaskRelation | `fromTask`, `toTask`, `type` | Unique `fromTask + toTask + type` |
| ProjectTaskLink | `project`, `task` | `project`, `task` |
| Rca | `task`, `title`, four report sections, `status`, `owner`, `reviewers[]`, `reviews[]`, `comments[]`, `attachments[]` | `task` |
| Notification | `user`, `type`, `message`, `entityId`, `isRead` | `user + createdAt` |
| ActivityLog | `entityType`, `entityId`, `actor`, `action`, `payload` | `entityType + entityId + createdAt` |
| ProjectPreference | `user`, `project`, `viewPreference`, `theme`, `themeSet` | Unique `user + project` |
| Upload | `filename`, `originalName`, `owner` | Unique `filename` |

Members, comments, reviews and attachments are embedded in their parent documents. Schemas enforce required fields and allowed values for roles, statuses, priorities and decisions. See [docs/DatabaseSchema.md](docs/DatabaseSchema.md) for more detail.

## Authentication and Security

- Passwords are hashed with `bcryptjs` (10 salt rounds).
- Signed JWT access tokens expire after 8 hours by default.
- Project permissions are checked in the API, not only hidden in the interface.
- Registration cannot assign the global admin role.
- Rate limits apply to the API, to failed logins and to registration.
- CORS allows one configured origin.
- Uploads are limited by size and file extension, require permission to download, and are sent as downloads. File contents are not scanned.
- User search input is escaped, and login rejects non-string credentials.
- CSV cells that could be read as spreadsheet formulas are neutralised.
- Secrets are read from environment variables.


## Testing

The API tests in `server/test/api.test.js` use the Node.js test runner. They cover access control, the RCA review cycle, uploads, user search, dependencies, deletion cleanup, notifications, CSV export, overdue calculation and login rate limiting.

> **Warning:** the test database is dropped before and after each run. Use a disposable database.

```bash
cd server
TEST_MONGO_URI=mongodb://127.0.0.1:27017/teamflow_test npm test
```

This syntax is for macOS, Linux and Git Bash. In PowerShell, set `$env:TEST_MONGO_URI` first.

To build and preview the frontend:

```bash
cd client
npm run build
npm run preview
```

There are no frontend tests and no lint script. `npm run check-data` in `server/` reports accounts using an old seed password and suspicious task links. Adding `-- --fix` deletes those links.

## Deployment

| Part | Host | Root directory | Build | Start or output |
|---|---|---|---|---|
| Frontend | Vercel | `client` | `npm run build` | `dist` |
| Backend | Render | `server` | `npm install` | `npm start` |
| Database | MongoDB Atlas | Not applicable | Not applicable | Managed service |

1. Create a MongoDB database and allow the backend to connect to it.
2. Deploy the backend with `MONGO_URI`, `JWT_SECRET` and `CLIENT_URL`.
3. Deploy the frontend with `VITE_API_URL` set to `https://<your-api-host>/api`.
4. Set `CLIENT_URL` to the exact frontend origin, without a trailing slash.

`client/vercel.json` rewrites all paths to `index.html` so page refreshes work. Redeploy the frontend after changing `VITE_API_URL`, because it is applied at build time.

## Limitations and Future Improvements

### Current limitations
- Notifications are polled every 30 seconds; there are no live WebSocket updates.
- Email delivery is only logged, not sent.
- There is no password reset, email verification or refresh token.
- Projects manage their own members; there are no separate workspaces or teams.
- Assignees and mentioned users are not restricted to project members.
- Rate limits and notification events work within a single server instance.

### Proposed improvements
These are not implemented yet.

- Live board and notification updates with WebSockets.
- Real email delivery with user notification settings.
- Password reset, email verification and safer session handling.
- Membership checks for assignees and mentions.
- Project editing and profile pages.
- Object storage for attachments.
- Deeper reports, such as trends and time to completion.
- Frontend tests, linting and continuous integration.

## Author and License

**Author:** [Kotla Sai Prakash Rao]

This project is licensed under the ISC License. See [LICENSE](LICENSE) for the full text.
