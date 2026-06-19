const boardEl = document.getElementById("board");
const gameStatus = document.getElementById("gameStatus");
const roomStatus = document.getElementById("roomStatusGame");
const roomPlayers = document.getElementById("roomPlayersGame");
const roomCodeInput = document.getElementById("roomCodeGame");
const createRoomButton = document.getElementById("createRoomGame");
const joinRoomButton = document.getElementById("joinRoomGame");
const leaveRoomButton = document.getElementById("leaveRoomGame");
const resetButton = document.getElementById("resetGame");
const alertBox = document.getElementById("alert");
const playerHeader = document.getElementById("playerHeader");
const winLine = document.getElementById("winLine");
const winLinePath = document.getElementById("winLinePath");
const scoreboardEl = document.getElementById("scoreboard");
const moveHistoryEl = document.getElementById("moveHistory");
const confettiCanvas = document.getElementById("confetti");

const token = localStorage.getItem("authToken");
let socket;
let currentRoom = null;
let currentGame = null;
let currentUser = null;
let previousBoard = Array(9).fill(null);
let lastResultSignature = null;
let sessionScores = new Map();
let confettiParticles = [];
let confettiTimer;

const showAlert = (message) => {
  alertBox.textContent = message;
  alertBox.classList.add("show");
};

const clearAlert = () => {
  alertBox.classList.remove("show");
  alertBox.textContent = "";
};


const createBoard = () => {
  boardEl.innerHTML = "";
  for (let i = 0; i < 9; i += 1) {
    const cell = document.createElement("button");
    cell.className = "cell";
    cell.type = "button";
    cell.dataset.index = String(i);
    cell.addEventListener("click", () => handleMove(i));
    boardEl.appendChild(cell);
  }
};

const resizeConfetti = () => {
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;
};

const spawnConfetti = (count = 100) => {
  resizeConfetti();
  const colors = ["#ff9f1c", "#2ec4b6", "#ff595e", "#6a4c93", "#1982c4"];
  confettiParticles = Array.from({ length: count }, () => ({
    x: Math.random() * confettiCanvas.width,
    y: -20 - Math.random() * 200,
    size: 6 + Math.random() * 6,
    speed: 4 + Math.random() * 6,
    drift: -2 + Math.random() * 4,
    color: colors[Math.floor(Math.random() * colors.length)],
    rotation: Math.random() * Math.PI,
  }));

  if (confettiTimer) {
    cancelAnimationFrame(confettiTimer);
  }

  const ctx = confettiCanvas.getContext("2d");
  const tick = () => {
    ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    confettiParticles.forEach((particle) => {
      particle.y += particle.speed;
      particle.x += particle.drift;
      particle.rotation += 0.05;
      ctx.save();
      ctx.translate(particle.x, particle.y);
      ctx.rotate(particle.rotation);
      ctx.fillStyle = particle.color;
      ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size);
      ctx.restore();
    });
    confettiParticles = confettiParticles.filter((particle) => particle.y < confettiCanvas.height + 30);
    if (confettiParticles.length > 0) {
      confettiTimer = requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  };

  tick();
};

const updateRoomStatus = () => {
  if (!currentRoom) {
    roomStatus.textContent = "Not connected to a room.";
    roomPlayers.innerHTML = "";
    return;
  }

  roomStatus.textContent = `Room ${currentRoom.code} (${currentRoom.gameType})`;
  roomPlayers.innerHTML = "";
  currentRoom.players.forEach((player) => {
    const div = document.createElement("div");
    div.className = "stat";
    div.textContent = `${player.username} (${player.symbol})`;
    roomPlayers.appendChild(div);
  });
};

const renderPlayerHeader = () => {
  playerHeader.innerHTML = "";
  if (!currentRoom) {
    return;
  }

  const isActive = currentGame && currentGame.status === "active";
  const currentTurn = currentGame ? currentGame.turn : null;
  const myId = currentUser ? currentUser.id : null;
  currentRoom.players.forEach((player) => {
    const chip = document.createElement("div");
    chip.className = "player-chip";
    const isMe = myId && player.id === myId;
    const meLabel = isMe ? " (you)" : "";
    const turnLabel = isActive && currentTurn === player.symbol ? " (turn)" : "";
    chip.textContent = `${player.username} (${player.symbol})${meLabel}${turnLabel}`;
    if (turnLabel) {
      chip.classList.add("active");
    }
    playerHeader.appendChild(chip);
  });
};

const getMySymbol = () => {
  if (!currentRoom || !currentUser) {
    return null;
  }

  const player = currentRoom.players.find((item) => item.id === currentUser.id);
  return player ? player.symbol : null;
};

const getPlayerBySymbol = (symbol) => {
  if (!currentRoom) {
    return null;
  }

  return currentRoom.players.find((player) => player.symbol === symbol) || null;
};

const updateGameStatus = () => {
  if (!currentGame) {
    gameStatus.textContent = "Connect to a room to start.";
    return;
  }

  if (currentGame.status === "waiting") {
    gameStatus.textContent = "Waiting for another player...";
    return;
  }

  if (currentGame.status === "draw") {
    gameStatus.textContent = "It is a draw.";
    return;
  }

  if (currentGame.status === "finished") {
    const winnerPlayer = getPlayerBySymbol(currentGame.winner);
    const winnerLabel = winnerPlayer ? `${winnerPlayer.username} (${currentGame.winner})` : currentGame.winner;
    gameStatus.textContent = `Winner: ${winnerLabel}`;
    return;
  }

  const mySymbol = getMySymbol();
  if (mySymbol && currentGame.turn === mySymbol) {
    gameStatus.textContent = "Your turn";
  } else {
    gameStatus.textContent = "Opponent's turn";
  }
};

const updateBoardUI = () => {
  const cells = boardEl.querySelectorAll(".cell");
  if (!currentGame) {
    cells.forEach((cell) => {
      cell.textContent = "";
      cell.disabled = true;
      cell.classList.remove("win");
    });
    winLine.classList.remove("show");
    return;
  }

  const mySymbol = getMySymbol();
  const isMyTurn = currentGame.turn === mySymbol && currentGame.status === "active";

  cells.forEach((cell, index) => {
    cell.textContent = currentGame.board[index] || "";
    cell.disabled = !isMyTurn || Boolean(currentGame.board[index]);
    const isWinningCell = currentGame.winLine && currentGame.winLine.includes(index);
    cell.classList.toggle("win", Boolean(isWinningCell));
  });
  resetButton.disabled = !(currentGame.status === "finished" || currentGame.status === "draw");
  updateWinLine();
};

const resetHistory = () => {
  moveHistoryEl.innerHTML = "";
  previousBoard = Array(9).fill(null);
};

const addMoveToHistory = (symbol, index) => {
  const row = Math.floor(index / 3) + 1;
  const col = (index % 3) + 1;
  const player = getPlayerBySymbol(symbol);
  const name = player ? player.username : symbol;
  const li = document.createElement("li");
  li.textContent = `${name} placed ${symbol} at (${row}, ${col})`;
  moveHistoryEl.appendChild(li);
};

const updateScoreboard = () => {
  scoreboardEl.innerHTML = "";
  if (!currentRoom) {
    return;
  }

  currentRoom.players.forEach((player) => {
    if (!sessionScores.has(player.id)) {
      sessionScores.set(player.id, { wins: 0, losses: 0, draws: 0 });
    }
  });

  currentRoom.players.forEach((player) => {
    const stats = sessionScores.get(player.id) || { wins: 0, losses: 0, draws: 0 };
    const row = document.createElement("div");
    row.className = "score-row";
    row.innerHTML = `
      <strong>${player.username} (${player.symbol})</strong>
      <div class="score-cell">${stats.wins} W</div>
      <div class="score-cell">${stats.losses} L</div>
      <div class="score-cell">${stats.draws} D</div>
    `;
    scoreboardEl.appendChild(row);
  });
};

const updateWinLine = () => {
  if (!currentGame || !currentGame.winLine) {
    winLine.classList.remove("show");
    return;
  }

  const line = currentGame.winLine;
  const mapping = {
    "0,1,2": [10, 16.7, 90, 16.7],
    "3,4,5": [10, 50, 90, 50],
    "6,7,8": [10, 83.3, 90, 83.3],
    "0,3,6": [16.7, 10, 16.7, 90],
    "1,4,7": [50, 10, 50, 90],
    "2,5,8": [83.3, 10, 83.3, 90],
    "0,4,8": [10, 10, 90, 90],
    "2,4,6": [90, 10, 10, 90],
  };

  const key = line.join(",");
  const coords = mapping[key];
  if (!coords) {
    winLine.classList.remove("show");
    return;
  }

  const [x1, y1, x2, y2] = coords;
  winLinePath.setAttribute("x1", String(x1));
  winLinePath.setAttribute("y1", String(y1));
  winLinePath.setAttribute("x2", String(x2));
  winLinePath.setAttribute("y2", String(y2));
  winLine.classList.add("show");
};

const updateUI = () => {
  updateRoomStatus();
  updateGameStatus();
  updateBoardUI();
  renderPlayerHeader();
  updateScoreboard();
};

const handleMove = (index) => {
  if (!socket || !currentRoom || !currentGame) {
    return;
  }

  socket.emit("game:move", { index });
};

const loadProfile = async () => {
  try {
    const response = await fetch("/api/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error("Failed to load profile");
    }

    const data = await response.json();
    currentUser = data.user;
  } catch (error) {
    showAlert("Please log in again.");
    setTimeout(() => {
      window.location.href = "/login.html";
    }, 800);
  }
};

const connectSocket = () => {
  socket = io({
    auth: { token },
  });

  socket.on("connect_error", (error) => {
    showAlert(error.message || "Socket error");
  });

  socket.on("room:created", (room) => {
    currentRoom = room;
    roomCodeInput.value = room.code;
    updateUI();
  });

  socket.on("room:joined", (room) => {
    currentRoom = room;
    updateUI();
  });

  socket.on("room:update", (room) => {
    if (currentRoom && room.code === currentRoom.code) {
      currentRoom = room;
      updateUI();
    }
  });

  socket.on("game:state", (game) => {
    if (!currentRoom || game.code !== currentRoom.code) {
      return;
    }

    currentGame = game;
    currentRoom.players = game.players;
    if (currentGame.board.every((cell) => cell === null)) {
      resetHistory();
      lastResultSignature = null;
    }

    const changedIndex = currentGame.board.findIndex(
      (cell, idx) => cell !== previousBoard[idx]
    );
    if (changedIndex !== -1 && currentGame.board[changedIndex]) {
      addMoveToHistory(currentGame.board[changedIndex], changedIndex);
    }

    previousBoard = [...currentGame.board];

    if (currentGame.status === "finished" || currentGame.status === "draw") {
      const signature = `${currentGame.status}-${currentGame.winner || "draw"}-${currentGame.board.join("")}`;
      if (signature !== lastResultSignature) {
        if (currentGame.status === "finished") {
          spawnConfetti();
          const winnerPlayer = getPlayerBySymbol(currentGame.winner);
          if (winnerPlayer) {
            const loser = currentRoom.players.find((player) => player.id !== winnerPlayer.id);
            const winnerStats = sessionScores.get(winnerPlayer.id);
            if (winnerStats) {
              winnerStats.wins += 1;
            }
            if (loser) {
              const loserStats = sessionScores.get(loser.id);
              if (loserStats) {
                loserStats.losses += 1;
              }
            }
          }
        } else {
          currentRoom.players.forEach((player) => {
            const stats = sessionScores.get(player.id);
            if (stats) {
              stats.draws += 1;
            }
          });
        }

        lastResultSignature = signature;
      }
    }

    updateUI();
  });

  socket.on("room:error", (payload) => {
    showAlert(payload.message || "Room error");
  });

  socket.on("game:error", (payload) => {
    showAlert(payload.message || "Game error");
  });
};

createRoomButton.addEventListener("click", () => {
  clearAlert();
  if (socket) {
    socket.emit("room:create", { gameType: "tictactoe" });
  }
});

joinRoomButton.addEventListener("click", () => {
  clearAlert();
  const code = String(roomCodeInput.value || "").trim();
  if (!code) {
    showAlert("Enter a room code");
    return;
  }

  if (socket) {
    socket.emit("room:join", { code });
  }
});

leaveRoomButton.addEventListener("click", () => {
  clearAlert();
  if (socket) {
    socket.emit("room:leave");
    currentRoom = null;
    currentGame = null;
    updateUI();
  }
});

resetButton.addEventListener("click", () => {
  clearAlert();
  if (socket) {
    socket.emit("game:reset");
  }
});

const init = async () => {
  if (!token) {
    window.location.href = "/login.html";
    return;
  }

  createBoard();
  await loadProfile();
  connectSocket();
  resetHistory();
  updateScoreboard();

  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  if (code) {
    roomCodeInput.value = code;
    socket.emit("room:join", { code });
  }
};

init();

window.addEventListener("resize", () => {
  resizeConfetti();
});

window.addEventListener("beforeunload", () => {
  if (socket) {
    socket.disconnect();
  }
});
