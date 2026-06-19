const form = document.getElementById("registerForm");
const alertBox = document.getElementById("alert");

const showAlert = (message) => {
  alertBox.textContent = message;
  alertBox.classList.add("show");
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  alertBox.classList.remove("show");

  const formData = new FormData(form);
  const payload = {
    username: formData.get("username"),
    password: formData.get("password"),
  };

  try {
    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok) {
      showAlert(data.message || "Registration failed");
      return;
    }

    localStorage.setItem("authToken", data.token);
    window.location.href = "/lobby.html";
  } catch (error) {
    showAlert("Network error. Try again.");
  }
});
