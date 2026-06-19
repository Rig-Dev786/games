const welcome = document.getElementById("welcome");
const statsContainer = document.getElementById("stats");
const matchesContainer = document.getElementById("matches");
const alertBox = document.getElementById("alert");
const logoutButton = document.getElementById("logout");
const gameTypeSelect = document.getElementById("gameType");
const roomCodeInput = document.getElementById("roomCode");
const createRoomButton = document.getElementById("createRoom");
const joinRoomButton = document.getElementById("joinRoom");
const leaveRoomButton = document.getElementById("leaveRoom");
const roomStatus = document.getElementById("roomStatus");
const roomPlayers = document.getElementById("roomPlayers");
const openGameLink = document.getElementById("openGame");

const token = localStorage.getItem("authToken");
let socket;
let currentRoomCode = null;

const showAlert = (message) => {
  alertBox.textContent = message;
  alertBox.classList.add("show");
};

const renderStats = (stats) => {
  statsContainer.innerHTML = "";
  const total =
    Number(stats.total_wins || 0) +
    Number(stats.total_losses || 0) +
    Number(stats.total_draws || 0);
  const winRate = total === 0 ? 0 : Math.round((stats.total_wins / total) * 100);

  const items = [
    { label: "Wins", value: stats.total_wins || 0 },
    { label: "Losses", value: stats.total_losses || 0 },
    { label: "Draws", value: stats.total_draws || 0 },
    { label: "Win rate", value: `${winRate}%` },
  ];

  items.forEach((item) => {
    const div = document.createElement("div");
    div.className = "stat";
    div.innerHTML = `<strong>${item.value}</strong><div>${item.label}</div>`;
    statsContainer.appendChild(div);
  });
};

const renderMatches = (matches) => {
  matchesContainer.innerHTML = "";
  if (!matches.length) {
    matchesContainer.textContent = "No matches yet.";
    return;
  }

  matches.forEach((match) => {
    const div = document.createElement("div");
    div.className = "stat";
    const winner = match.winner_id ? `Winner: ${match.winner_id}` : "Draw";
    const status = match.status ? `Status: ${match.status}` : "";
    div.innerHTML = `<strong>${match.game_type}</strong><div>${winner}</div><div>${status}</div>`;
    matchesContainer.appendChild(div);
  });
};

const setRoomControls = (inRoom) => {
  createRoomButton.disabled = inRoom;
  joinRoomButton.disabled = inRoom;
  leaveRoomButton.disabled = !inRoom;
  openGameLink.toggleAttribute("aria-disabled", !inRoom);
  if (!inRoom) {
    openGameLink.href = "/tictactoe.html";
  }
};

const renderRoomPlayers = (players) => {
  roomPlayers.innerHTML = "";
  if (!players.length) {
    roomPlayers.textContent = "No players yet.";
    return;
  }

  players.forEach((player) => {
    const div = document.createElement("div");
    div.className = "stat";
    div.textContent = player.username;
    roomPlayers.appendChild(div);
  });
};

const updateRoomUI = (room, message) => {
  currentRoomCode = room.code;
  roomCodeInput.value = room.code;
  roomStatus.textContent = message || `Room ${room.code} (${room.gameType})`;
  renderRoomPlayers(room.players || []);
  setRoomControls(true);
  openGameLink.href = `/tictactoe.html?code=${room.code}`;
};

const resetRoomUI = () => {
  currentRoomCode = null;
  roomStatus.textContent = "Not connected to a room.";
  roomPlayers.innerHTML = "";
  setRoomControls(false);
};

const loadDashboard = async () => {
  if (!token) {
    window.location.href = "/login.html";
    return;
  }

  try {
    const response = await fetch("/api/dashboard", {
      headers: { Authorization: `Bearer ${token}` },
    });

    const data = await response.json();
    if (!response.ok) {
      showAlert(data.message || "Failed to load dashboard");
      return;
    }

    welcome.textContent = `Welcome, ${data.user.username}`;
    renderStats(data.stats || {});
    renderMatches(data.recentMatches || []);
  } catch (error) {
    showAlert("Network error. Try again.");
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
    updateRoomUI(room, `Room ${room.code} created`);
  });

  socket.on("room:joined", (room) => {
    updateRoomUI(room, `Joined room ${room.code}`);
  });

  socket.on("room:update", (room) => {
    if (currentRoomCode && room.code === currentRoomCode) {
      updateRoomUI(room);
    }
  });

  socket.on("room:error", (payload) => {
    showAlert(payload.message || "Room error");
  });
};

createRoomButton.addEventListener("click", () => {
  if (!socket) {
    return;
  }

  socket.emit("room:create", { gameType: gameTypeSelect.value });
});

joinRoomButton.addEventListener("click", () => {
  if (!socket) {
    return;
  }

  const code = String(roomCodeInput.value || "").trim();
  if (!code) {
    showAlert("Enter a room code");
    return;
  }

  socket.emit("room:join", { code });
});

leaveRoomButton.addEventListener("click", () => {
  if (!socket) {
    return;
  }

  socket.emit("room:leave");
  resetRoomUI();
});

openGameLink.addEventListener("click", (event) => {
  if (!currentRoomCode) {
    event.preventDefault();
    showAlert("Create or join a room first");
  }
});

logoutButton.addEventListener("click", () => {
  localStorage.removeItem("authToken");
  window.location.href = "/login.html";
});

loadDashboard();
resetRoomUI();
connectSocket();

window.addEventListener("beforeunload", () => {
  if (socket) {
    socket.disconnect();
  }
});
