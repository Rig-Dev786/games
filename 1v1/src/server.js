require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const http = require("http");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const pool = require("./db");

const app = express();
const port = process.env.PORT || 4000;
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  console.warn("JWT_SECRET is not set. Auth routes will fail.");
}

const activeRooms = new Map();
const ROOM_CODE_LENGTH = 6;
const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_EMPTY_TTL_MS = 10 * 60 * 1000;

const generateRoomCode = () => {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const index = Math.floor(Math.random() * ROOM_CODE_CHARS.length);
    code += ROOM_CODE_CHARS[index];
  }
  return code;
};

const createUniqueRoomCode = () => {
  let attempts = 0;
  let code = generateRoomCode();
  while (activeRooms.has(code) && attempts < 5) {
    code = generateRoomCode();
    attempts += 1;
  }
  return code;
};

const pruneEmptyRooms = () => {
  const now = Date.now();
  for (const [code, room] of activeRooms.entries()) {
    if (room.players.length === 0 && room.emptySince && now - room.emptySince > ROOM_EMPTY_TTL_MS) {
      activeRooms.delete(code);
    }
  }
};

const createGameState = () => ({
  board: Array(9).fill(null),
  turn: "X",
  status: "waiting",
  winner: null,
  winLine: null,
});

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const getWinner = (board) => {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a, b, c] };
    }
  }

  return null;
};

const initGameForRoom = (room) => {
  room.game = createGameState();
  room.game.persisted = false;
};

const buildRoomSnapshot = (room) => ({
  code: room.code,
  gameType: room.gameType,
  players: room.players.map((player) => ({
    id: player.userId,
    username: player.username,
    symbol: player.symbol,
  })),
});

const buildGameSnapshot = (room) => ({
  code: room.code,
  gameType: room.gameType,
  board: room.game ? room.game.board : [],
  turn: room.game ? room.game.turn : "X",
  status: room.game ? room.game.status : "waiting",
  winner: room.game ? room.game.winner : null,
  winLine: room.game ? room.game.winLine : null,
  players: room.players.map((player) => ({
    id: player.userId,
    username: player.username,
    symbol: player.symbol,
  })),
});

const getNextSymbol = (room) => {
  const used = new Set(room.players.map((player) => player.symbol));
  if (!used.has("X")) {
    return "X";
  }
  if (!used.has("O")) {
    return "O";
  }
  return "X";
};

const swapPlayerSymbols = (room) => {
  room.players = room.players.map((player) => ({
    ...player,
    symbol: player.symbol === "X" ? "O" : "X",
  }));
};

const recordMatchResult = async (room) => {
  if (!room || !room.game || room.game.persisted) {
    return;
  }

  const [playerX, playerO] = [
    room.players.find((player) => player.symbol === "X"),
    room.players.find((player) => player.symbol === "O"),
  ];

  if (!playerX || !playerO) {
    return;
  }

  const winnerSymbol = room.game.winner;
  const winnerId = winnerSymbol === "X" ? playerX.userId : winnerSymbol === "O" ? playerO.userId : null;

  try {
    await pool.query(
      "INSERT INTO matches (game_type, player1_id, player2_id, winner_id, status) VALUES ($1, $2, $3, $4, $5)",
      [room.gameType, playerX.userId, playerO.userId, winnerId, "completed"]
    );

    if (winnerId) {
      const loserId = winnerId === playerX.userId ? playerO.userId : playerX.userId;
      await pool.query("UPDATE user_stats SET total_wins = total_wins + 1 WHERE user_id = $1", [winnerId]);
      await pool.query("UPDATE user_stats SET total_losses = total_losses + 1 WHERE user_id = $1", [loserId]);
    } else {
      await pool.query("UPDATE user_stats SET total_draws = total_draws + 1 WHERE user_id = $1", [playerX.userId]);
      await pool.query("UPDATE user_stats SET total_draws = total_draws + 1 WHERE user_id = $1", [playerO.userId]);
    }

    room.game.persisted = true;
  } catch (error) {
    console.error("Failed to record match", error);
  }
};

const removePlayerFromRoom = (socket) => {
  const roomCode = socket.data.roomCode;
  if (!roomCode) {
    return;
  }

  const room = activeRooms.get(roomCode);
  if (!room) {
    socket.data.roomCode = null;
    return;
  }

  room.players = room.players.filter((player) => player.socketId !== socket.id);
  socket.leave(roomCode);
  socket.data.roomCode = null;

  if (room.players.length === 0) {
    room.emptySince = Date.now();
    initGameForRoom(room);
    return;
  }

  if (room.game) {
    room.game.status = "waiting";
    if (room.players.length === 1) {
      room.game.turn = room.players[0].symbol;
    }
  }

  io.to(roomCode).emit("room:update", buildRoomSnapshot(room));
  io.to(roomCode).emit("game:state", buildGameSnapshot(room));
};

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: "Missing token" });
  }

  try {
    const payload = jwt.verify(token, jwtSecret);
    req.user = { id: payload.id, username: payload.username };
    return next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid token" });
  }
};

io.use((socket, next) => {
  const token = socket.handshake.auth ? socket.handshake.auth.token : null;
  if (!token) {
    return next(new Error("Missing token"));
  }

  try {
    const payload = jwt.verify(token, jwtSecret);
    socket.user = { id: payload.id, username: payload.username };
    return next();
  } catch (error) {
    return next(new Error("Invalid token"));
  }
});

io.on("connection", (socket) => {
  socket.on("room:create", ({ gameType } = {}) => {
    pruneEmptyRooms();
    removePlayerFromRoom(socket);

    const code = createUniqueRoomCode();
    const room = {
      code,
      gameType: gameType || "tictactoe",
      game: createGameState(),
      players: [
        {
          socketId: socket.id,
          userId: socket.user.id,
          username: socket.user.username,
          symbol: "X",
        },
      ],
    };

    activeRooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;

    socket.emit("room:created", buildRoomSnapshot(room));
    io.to(code).emit("room:update", buildRoomSnapshot(room));
    io.to(code).emit("game:state", buildGameSnapshot(room));
  });

  socket.on("room:join", ({ code } = {}) => {
    pruneEmptyRooms();
    const roomCode = String(code || "").trim().toUpperCase();
    const room = activeRooms.get(roomCode);

    if (!room) {
      socket.emit("room:error", { message: "Room not found" });
      return;
    }

    if (room.players.length >= 2) {
      socket.emit("room:error", { message: "Room is full" });
      return;
    }

    const alreadyJoined = room.players.some((player) => player.userId === socket.user.id);
    if (alreadyJoined) {
      socket.emit("room:error", { message: "You are already in this room" });
      return;
    }

    if (room.players.length === 0) {
      room.emptySince = null;
      initGameForRoom(room);
    }

    removePlayerFromRoom(socket);

    room.players.push({
      socketId: socket.id,
      userId: socket.user.id,
      username: socket.user.username,
      symbol: getNextSymbol(room),
    });

    if (room.game) {
      room.game.status = room.players.length === 2 ? "active" : "waiting";
    }

    socket.join(roomCode);
    socket.data.roomCode = roomCode;

    socket.emit("room:joined", buildRoomSnapshot(room));
    io.to(roomCode).emit("room:update", buildRoomSnapshot(room));
    io.to(roomCode).emit("game:state", buildGameSnapshot(room));
  });

  socket.on("room:leave", () => {
    removePlayerFromRoom(socket);
  });

  socket.on("game:move", async ({ index } = {}) => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) {
      socket.emit("game:error", { message: "Join a room first" });
      return;
    }

    const room = activeRooms.get(roomCode);
    if (!room || !room.game) {
      socket.emit("game:error", { message: "Room not found" });
      return;
    }

    if (room.game.status !== "active") {
      socket.emit("game:error", { message: "Game is not active" });
      return;
    }

    const player = room.players.find((item) => item.socketId === socket.id);
    if (!player) {
      socket.emit("game:error", { message: "Player not in room" });
      return;
    }

    if (player.symbol !== room.game.turn) {
      socket.emit("game:error", { message: "Not your turn" });
      return;
    }

    const moveIndex = Number(index);
    if (Number.isNaN(moveIndex) || moveIndex < 0 || moveIndex > 8) {
      socket.emit("game:error", { message: "Invalid move" });
      return;
    }

    if (room.game.board[moveIndex]) {
      socket.emit("game:error", { message: "Cell already taken" });
      return;
    }

    room.game.board[moveIndex] = player.symbol;

    const winResult = getWinner(room.game.board);
    if (winResult) {
      room.game.status = "finished";
      room.game.winner = winResult.winner;
      room.game.winLine = winResult.line;
    } else if (room.game.board.every((cell) => cell)) {
      room.game.status = "draw";
      room.game.winLine = null;
    } else {
      room.game.turn = room.game.turn === "X" ? "O" : "X";
    }

    if (room.game.status === "finished" || room.game.status === "draw") {
      await recordMatchResult(room);
    }

    io.to(roomCode).emit("game:state", buildGameSnapshot(room));
  });

  socket.on("game:reset", () => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) {
      return;
    }

    const room = activeRooms.get(roomCode);
    if (!room) {
      return;
    }

    initGameForRoom(room);
    if (room.players.length === 2) {
      swapPlayerSymbols(room);
    }
    if (room.players.length === 2) {
      room.game.status = "active";
    }

    io.to(roomCode).emit("game:state", buildGameSnapshot(room));
  });

  socket.on("disconnect", () => {
    removePlayerFromRoom(socket);
  });
});

app.post("/api/auth/register", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "").trim();

  if (!username || !password) {
    return res.status(400).json({ message: "Username and password required" });
  }

  try {
    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ message: "Username already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const createdUser = await pool.query(
      "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
      [username, passwordHash]
    );

    const user = createdUser.rows[0];
    await pool.query("INSERT INTO user_stats (user_id) VALUES ($1)", [user.id]);

    const token = jwt.sign({ id: user.id, username: user.username }, jwtSecret, {
      expiresIn: "7d",
    });

    return res.status(201).json({ token, user });
  } catch (error) {
    return res.status(500).json({ message: "Registration failed" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "").trim();

  if (!username || !password) {
    return res.status(400).json({ message: "Username and password required" });
  }

  try {
    const userResult = await pool.query(
      "SELECT id, username, password_hash FROM users WHERE username = $1",
      [username]
    );
    const user = userResult.rows[0];

    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign({ id: user.id, username: user.username }, jwtSecret, {
      expiresIn: "7d",
    });

    return res.json({ token, user: { id: user.id, username: user.username } });
  } catch (error) {
    return res.status(500).json({ message: "Login failed" });
  }
});

app.get("/api/me", authenticateToken, async (req, res) => {
  try {
    const statsResult = await pool.query(
      "SELECT total_wins, total_losses, total_draws FROM user_stats WHERE user_id = $1",
      [req.user.id]
    );
    const stats = statsResult.rows[0] || { total_wins: 0, total_losses: 0, total_draws: 0 };

    return res.json({
      user: { id: req.user.id, username: req.user.username },
      stats,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load user" });
  }
});

app.get("/api/dashboard", authenticateToken, async (req, res) => {
  try {
    const statsResult = await pool.query(
      "SELECT total_wins, total_losses, total_draws FROM user_stats WHERE user_id = $1",
      [req.user.id]
    );
    const stats = statsResult.rows[0] || { total_wins: 0, total_losses: 0, total_draws: 0 };

    const matchesResult = await pool.query(
      "SELECT id, player1_id, player2_id, winner_id, game_type, status, created_at FROM matches WHERE player1_id = $1 OR player2_id = $1 ORDER BY created_at DESC NULLS LAST LIMIT 10",
      [req.user.id]
    );

    return res.json({
      user: { id: req.user.id, username: req.user.username },
      stats,
      recentMatches: matchesResult.rows,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load dashboard" });
  }
});

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (error) {
    res.status(500).json({ status: "error", message: "Database unavailable" });
  }
});

server.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
