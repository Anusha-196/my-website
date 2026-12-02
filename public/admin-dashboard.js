(() => {
  const token = sessionStorage.getItem("markAdminToken");
  const message = (id, text, error = false) => {
    const node = document.getElementById(id);
    node.textContent = text;
    node.classList.toggle("error", error);
  };
  const clearSession = () => {
    sessionStorage.removeItem("markAdminToken");
    sessionStorage.removeItem("markAdminRole");
  };
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const api = async (url, options = {}) => {
    const headers = { ...(options.headers || {}), Authorization: `Bearer ${token}` };
    if (options.body) headers["Content-Type"] = "application/json";
    const response = await fetch(url, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || "Request failed.");
      error.status = response.status;
      throw error;
    }
    return data;
  };
  const requireSignIn = error => {
    if (error.status === 401 || error.status === 403) {
      clearSession();
      location.replace("/admin-login.html");
      return true;
    }
    return false;
  };

  if (!token) {
    location.replace("/admin-login.html");
    return;
  }

  const list = document.getElementById("adminJobsList");
  const renderJobs = jobs => {
    if (!jobs.length) {
      list.innerHTML = '<p class="empty">No jobs yet. Publish a listing above to get started.</p>';
      return;
    }
    list.innerHTML = jobs.map(job => `
      <article class="job-admin-card">
        <div class="job-admin-copy">
          <h3>${escapeHtml(job.title)}</h3>
          <p>${escapeHtml(job.department || "General")} · ${escapeHtml(job.location || "Location not specified")}</p>
          <span class="badge ${job.published === false ? "muted" : ""}">${job.published === false ? "Unpublished" : "Published"}</span>
        </div>
        <div class="job-admin-actions">
          <button class="button outline" type="button" data-toggle-job="${escapeHtml(job.id)}" data-published="${job.published !== false}">${job.published === false ? "Publish" : "Unpublish"}</button>
          <button class="button outline" type="button" data-delete-job="${escapeHtml(job.id)}">Delete</button>
        </div>
      </article>`).join("");
  };
  const loadJobs = async () => {
    list.setAttribute("aria-busy", "true");
    try {
      renderJobs(await api("/api/admin/jobs", { cache: "no-store" }));
      message("jobsMessage", "");
    } catch (error) {
      if (!requireSignIn(error)) message("jobsMessage", error.message, true);
    } finally {
      list.setAttribute("aria-busy", "false");
    }
  };

  document.getElementById("adminLogout").addEventListener("click", () => {
    clearSession();
    location.replace("/admin-login.html");
  });
  document.getElementById("refreshJobs").addEventListener("click", loadJobs);
  document.getElementById("jobForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    message("jobFormMessage", "");
    try {
      const body = Object.fromEntries(new FormData(form).entries());
      const result = await api("/api/admin/jobs", { method: "POST", body: JSON.stringify(body) });
      form.reset();
      message("jobFormMessage", result.message);
      await loadJobs();
    } catch (error) {
      if (!requireSignIn(error)) message("jobFormMessage", error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  list.addEventListener("click", async event => {
    const toggle = event.target.closest("[data-toggle-job]");
    const remove = event.target.closest("[data-delete-job]");
    if (!toggle && !remove) return;
    if (remove && !confirm("Delete this job listing? This cannot be undone.")) return;
    const button = toggle || remove;
    button.disabled = true;
    try {
      if (toggle) {
        await api(`/api/admin/jobs/${encodeURIComponent(toggle.dataset.toggleJob)}`, {
          method: "PATCH",
          body: JSON.stringify({ published: toggle.dataset.published !== "true" })
        });
      } else {
        await api(`/api/admin/jobs/${encodeURIComponent(remove.dataset.deleteJob)}`, { method: "DELETE" });
      }
      await loadJobs();
    } catch (error) {
      if (!requireSignIn(error)) message("jobsMessage", error.message, true);
      button.disabled = false;
    }
  });

  api("/api/auth/me").then(user => {
    if (user.role !== "admin") {
      clearSession();
      location.replace("/admin-login.html");
      return;
    }
    sessionStorage.setItem("markAdminRole", "admin");
    document.getElementById("adminIdentity").textContent = `Signed in as ${user.email}`;
    loadJobs();
  }).catch(error => {
    if (!requireSignIn(error)) message("jobsMessage", error.message, true);
  });
})();
