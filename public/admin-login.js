const form = document.querySelector("#adminLoginForm");
const button = form.querySelector("button[type=submit]");
const message = document.querySelector("#loginMessage");

form.addEventListener("submit", async event => {
  event.preventDefault();
  button.disabled = true;
  message.textContent = "";
  message.classList.remove("error");

  try {
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: form.elements.email.value,
        password: form.elements.password.value,
        role: "admin"
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Sign in failed.");
    sessionStorage.setItem("markAdminToken", data.token);
    sessionStorage.setItem("markAdminRole", "admin");
    location.assign("/admin.html");
  } catch (error) {
    message.textContent = error.message || "Unable to sign in. Please try again.";
    message.classList.add("error");
  } finally {
    button.disabled = false;
  }
});

