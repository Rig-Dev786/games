# 1v1 Games Platform

A multiplayer platform for simple 2-player games with authentication, matchmaking, real-time gameplay, and match history. Current game: Tic-Tac-Toe.

## Tech Stack
- Backend: Node.js, Express
- Realtime: Socket.io
- Database: PostgreSQL
- Auth: JWT
- Frontend: HTML/CSS/JS (vanilla)

## Features
- User registration and login (JWT)
- Protected dashboard with stats and recent matches
- Lobby with room creation/joining
- Tic-Tac-Toe with real-time sync, win detection, and rematch
- Match persistence + stats updates
- Retro 90s UI theme with animations

## Project Structure
- `src/server.js` - API + Socket.io server
- `src/db.js` - Postgres pool
- `public/` - Frontend pages, JS, and styles

## Setup
### 1) Install dependencies
```bash
npm install
```

### 2) Configure environment
Create `.env` using `.env.example` as a template:
```
PORT=4000
DATABASE_URL=postgresql://USERNAME:PASSWORD@localhost:5432/DB_NAME
PGSSLMODE=disable
JWT_SECRET=your_long_random_secret
```

### 3) Run the server
```bash
npm run dev
```

Open: `http://localhost:4000/`

## Database Schema (PostgreSQL)
These are the expected columns used by the app.

### users
- `id` (serial, primary key)
- `username` (varchar, unique)
- `password_hash` (varchar)
- `created_at` (timestamp)

### user_stats
- `user_id` (int, primary key, FK to users)
- `total_wins` (int, default 0)
- `total_losses` (int, default 0)
- `total_draws` (int, default 0)

### matches
- `id` (serial, primary key)
- `game_type` (varchar)
- `player1_id` (int, FK)
- `player2_id` (int, FK)
- `winner_id` (int, FK, nullable)
- `status` (varchar)
- `created_at` (timestamp)

## Scripts
- `npm run dev` - start with nodemon
- `npm start` - start without nodemon

## API Routes
- `POST /api/auth/register` - create user
- `POST /api/auth/login` - login user
- `GET /api/me` - get profile + stats (JWT required)
- `GET /api/dashboard` - stats + recent matches (JWT required)
- `GET /api/health` - DB health check

## Socket.io Events
### Client -> Server
- `room:create` { gameType }
- `room:join` { code }
- `room:leave`
- `game:move` { index }
- `game:reset`

### Server -> Client
- `room:created`
- `room:joined`
- `room:update`
- `room:error`
- `game:state`
- `game:error`

## Game Flow (Tic-Tac-Toe)
1. Player A creates a room and gets a code.
2. Player B joins with the code.
3. Server assigns X/O and starts the game.
4. Moves are validated server-side and broadcast.
5. Win/draw ends the game, match is stored, stats updated.
6. Rematch swaps symbols and resets the board.

## Troubleshooting
- **Registration fails**: check `JWT_SECRET` and DB column names.
- **Dashboard 500**: verify `matches` columns match schema above.
- **Same username in both tabs**: use different browsers or incognito (localStorage is shared).
- **Socket errors**: verify JWT and server is running.

## Changelog (keep updated as you add features)
Use this template to track changes over time.

### Unreleased
- 

### 2026-05-22
- Auth + dashboard (JWT + stats)
- Lobby + room creation/joining
- Tic-Tac-Toe real-time gameplay
- Match persistence + stats updates
- Retro 90s UI redesign

## Next Ideas
- Leaderboard page (top wins)
- Turn timer + auto forfeit
- Second game (Connect 4)
- Match replay + move history export
