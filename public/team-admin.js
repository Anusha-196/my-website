// Team management is initialized only after the existing admin session is verified.
(() => {
  if (sessionStorage.getItem("markAdminRole") === "admin") return;
  const manager = $("#adminTeam");
  if (!manager) return;
  const form = $("#teamMemberForm"), list = $("#adminTeamList");
  const preview = $("#teamPhotoPreview");
  const field = name => form.elements.namedItem(name);
  let members = [], editingId = null, previewObjectUrl = null, sessionVersion = 0, busy = false;

  function revokePreview() {
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
  function resetEditor() {
    revokePreview(); form.reset(); editingId = null;
    field("active").checked = true;
    preview.src = TEAM_FALLBACK_PHOTO;
    $("#teamFormHeading").textContent = "Add team member";
    $("#teamSave").textContent = "Add member";
    $("#teamCancel").hidden = true;
    message("teamFormMessage", "");
  }
  function setBusy(value) {
    busy = value;
    $$("button,input,textarea,select", manager).forEach(control => control.disabled = value);
    form.setAttribute("aria-busy", String(value));
  }
  function reportError(id, error) {
    if (error.status === 401) {
      adminToken = ""; sessionStorage.removeItem("markAdminToken");
      $("#adminPanel").hidden = true; $("#adminLoginWrap").hidden = false;
      document.dispatchEvent(new Event("admin:signed-out"));
      message("adminLoginMessage", "Your session expired. Please sign in again.", true);
      return;
    }
    message(id, error.message, true);
  }
  function renderMembers() {
    list.innerHTML = members.length ? members.map(member => `<article class="admin-team-member">
      <img src="${escapeHtml(teamPhotoUrl(member.photo))}" alt="${escapeHtml(member.name)}" class="team-photo" data-team-photo width="64" height="64">
      <div class="admin-team-member-info"><h4>${escapeHtml(member.name)}</h4><p>${escapeHtml(member.role)}${member.department ? ` &middot; ${escapeHtml(member.department)}` : ""}</p><span class="team-visibility ${member.active ? "is-visible" : "is-hidden"}">${member.active ? "Visible on website" : "Hidden from website"}</span>
      <div class="team-member-actions"><button type="button" class="button outline" data-team-action="edit" data-team-id="${escapeHtml(member.id)}" aria-label="Edit ${escapeHtml(member.name)}">Edit</button><button type="button" class="button outline" data-team-action="visibility" data-team-id="${escapeHtml(member.id)}" aria-label="${member.active ? "Hide" : "Show"} ${escapeHtml(member.name)}">${member.active ? "Hide" : "Show"}</button><button type="button" class="button outline team-delete" data-team-action="delete" data-team-id="${escapeHtml(member.id)}" aria-label="Delete ${escapeHtml(member.name)}">Delete</button></div></div>
    </article>`).join("") : '<p class="empty-state">No team members yet. Add your first member using the form.</p>';
    applyTeamPhotoFallbacks(list);
  }
  async function loadAdminTeam() {
    if (!adminToken) return;
    const version = sessionVersion;
    list.setAttribute("aria-busy", "true");
    try {
      const rows = await api("/api/admin/team", { cache: "no-store" });
      if (version !== sessionVersion || !adminToken) return;
      members = rows; renderMembers();
      message("teamAdminMessage", "");
    } catch (error) {
      if (version === sessionVersion) reportError("teamAdminMessage", error);
    } finally { if (version === sessionVersion) list.setAttribute("aria-busy", "false"); }
  }
  function editMember(member) {
    resetEditor(); editingId = String(member.id);
    ["name", "role", "department", "bio", "linkedin"].forEach(name => field(name).value = member[name] || "");
    field("skills").value = (member.skills || []).join(", ");
    field("active").checked = member.active;
    preview.src = teamPhotoUrl(member.photo);
    $("#teamFormHeading").textContent = "Edit team member";
    $("#teamSave").textContent = "Save changes";
    $("#teamCancel").hidden = false;
    field("name").focus();
    form.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  list.addEventListener("click", async event => {
    const button = event.target.closest("[data-team-action]");
    if (!button || busy || !adminToken) return;
    const member = members.find(item => String(item.id) === button.dataset.teamId);
    if (!member) return;
    const action = button.dataset.teamAction;
    if (action === "edit") { editMember(member); return; }
    if (action === "delete" && !confirm(`Delete ${member.name} from the team? This cannot be undone.`)) return;
    const version = sessionVersion;
    setBusy(true); message("teamAdminMessage", "");
    try {
      const result = await api(`/api/admin/team/${encodeURIComponent(member.id)}`, action === "delete" ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ active: !member.active }) });
      if (version !== sessionVersion || !adminToken) return;
      if (String(editingId) === String(member.id)) {
        if (action === "delete") resetEditor();
        else field("active").checked = !member.active;
      }
      await loadAdminTeam(); await loadTeam();
      if (version !== sessionVersion || !adminToken) return;
      message("teamAdminMessage", action === "visibility" ? `${member.name} is now ${member.active ? "hidden" : "visible"} on the website.` : result.message);
      $("#teamRefresh").focus();
    } catch (error) { if (version === sessionVersion) reportError("teamAdminMessage", error); }
    finally { if (version === sessionVersion) setBusy(false); }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !adminToken) return;
    const data = new FormData(form);
    data.set("active", String(field("active").checked));
    data.set("removePhoto", String(field("removePhoto").checked));
    if (!field("photo").files.length) data.delete("photo");
    const version = sessionVersion;
    setBusy(true); message("teamFormMessage", "Saving member...");
    try {
      const url = editingId === null ? "/api/admin/team" : `/api/admin/team/${encodeURIComponent(editingId)}`;
      const result = await api(url, { method: editingId === null ? "POST" : "PATCH", body: data });
      if (version !== sessionVersion || !adminToken) return;
      resetEditor();
      await loadAdminTeam(); await loadTeam();
      if (version !== sessionVersion || !adminToken) return;
      message("teamFormMessage", result.message); field("name").focus();
    } catch (error) { if (version === sessionVersion) reportError("teamFormMessage", error); }
    finally { if (version === sessionVersion) setBusy(false); }
  });
  field("photo").addEventListener("change", () => {
    revokePreview();
    const file = field("photo").files[0];
    if (!file) { preview.src = teamPhotoUrl(members.find(member => String(member.id) === editingId)?.photo); return; }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      field("photo").value = "";
      preview.src = teamPhotoUrl(members.find(member => String(member.id) === editingId)?.photo);
      message("teamFormMessage", "Choose a JPG, PNG or WebP image, up to 5 MB.", true); return;
    }
    field("removePhoto").checked = false;
    previewObjectUrl = URL.createObjectURL(file); preview.src = previewObjectUrl;
    message("teamFormMessage", "");
  });
  field("removePhoto").addEventListener("change", () => {
    revokePreview(); field("photo").value = "";
    preview.src = field("removePhoto").checked ? TEAM_FALLBACK_PHOTO : teamPhotoUrl(members.find(member => String(member.id) === editingId)?.photo);
  });
  preview.addEventListener("error", () => { if (!preview.src.endsWith(TEAM_FALLBACK_PHOTO)) preview.src = TEAM_FALLBACK_PHOTO; });
  $("#teamCancel").addEventListener("click", () => { resetEditor(); field("name").focus(); });
  $("#teamRefresh").addEventListener("click", loadAdminTeam);
  document.addEventListener("admin:signed-in", () => { sessionVersion++; loadAdminTeam(); });
  document.addEventListener("admin:signed-out", () => {
    sessionVersion++; members = []; resetEditor(); setBusy(false);
    list.innerHTML = '<p class="empty-state">Sign in to load team members.</p>';
    message("teamAdminMessage", "");
  });
  if (adminToken && !$("#adminPanel").hidden) loadAdminTeam();
})();
