const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const api = async (url, options={}) => {
  const headers = {...(options.headers||{})};
  if (options.body && !(options.body instanceof FormData)) headers["Content-Type"]="application/json";
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  const r = await fetch(url,{...options,headers});
  let data={}; try { data=await r.json(); } catch {}
  if(!r.ok) {const error=new Error(data.message || "Something went wrong. Please try again.");error.status=r.status;throw error;}
  return data;
};
let adminToken = sessionStorage.getItem("markAdminToken") || "";
function toast(message){const t=$("#toast");t.textContent=message;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),3000)}
function message(id,text,error=false){const el=$("#"+id);if(!el)return;el.textContent=text;el.classList.toggle("error",error)}
function escapeHtml(v=""){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function formObject(form){return Object.fromEntries(new FormData(form).entries())}
$("#year").textContent=new Date().getFullYear();
const menuToggle=$("#menuToggle"),mainNav=$("#mainNav");
function setMenuOpen(open){mainNav.classList.toggle("open",open);menuToggle.setAttribute("aria-expanded",String(open));menuToggle.setAttribute("aria-label",open?"Close navigation":"Open navigation")}
menuToggle.setAttribute("aria-controls","mainNav");menuToggle.setAttribute("aria-expanded","false");
menuToggle.addEventListener("click",()=>setMenuOpen(!mainNav.classList.contains("open")));
$$('#mainNav a').forEach(a=>a.addEventListener("click",()=>setMenuOpen(false)));
mainNav.addEventListener("keydown",e=>{if(e.key==="Escape"){setMenuOpen(false);menuToggle.focus()}});
$$("[data-service]").forEach(a=>a.addEventListener("click",()=>{$("#serviceSelect").value=a.dataset.service}));
try{const service=sessionStorage.getItem("selectedService");if(service){const select=$("#serviceSelect");if([...select.options].some(option=>option.value===service))select.value=service;sessionStorage.removeItem("selectedService")}}catch{}
async function loadJobs(){
 const box=$("#jobList");
 try{
  const jobs=await api("/api/jobs");
  if(!jobs.length){box.innerHTML='<div class="empty-state">No current openings are published right now. Please check again later.</div>';return}
  box.innerHTML=jobs.map(j=>`<article class="job-item"><div><h4>${escapeHtml(j.title)}</h4><p>${escapeHtml(j.department||"Team")} · ${escapeHtml(j.location||"Location shared during hiring")}</p><div class="job-meta"><span>${escapeHtml(j.type||"Opportunity")}</span><span>${escapeHtml(j.workMode||"Work mode TBC")}</span>${j.compensation?`<span>${escapeHtml(j.compensation)}</span>`:""}</div></div><button class="button" data-apply="${escapeHtml(j.title)}">Apply Now →</button></article>`).join("");
  $$("[data-apply]",box).forEach(b=>b.addEventListener("click",()=>openApply(b.dataset.apply)));
 }catch{box.innerHTML='<div class="empty-state">Current openings could not be loaded. Please try again later.</div>'}
}
function openApply(role){
 const previousFocus=document.activeElement;
 const modal=document.createElement("div");modal.className="apply-overlay";
 modal.innerHTML=`<div class="apply-modal" role="dialog" aria-modal="true" aria-labelledby="applyTitle" aria-describedby="applyIntro" tabindex="-1">
 <header class="apply-header"><div class="eyebrow blue">CAREER APPLICATION</div><h2 id="applyTitle">Apply for this role</h2><p id="applyIntro">Tell us about yourself. Fields marked * are required.</p><button type="button" class="modal-close" aria-label="Close application">&times;</button></header>
 <form id="applyForm" enctype="multipart/form-data">
 <div class="apply-body">
 <fieldset class="apply-section"><legend>Personal details</legend><div class="form-grid">
 <label>Full name *<input name="name" autocomplete="name" required maxlength="120"></label>
 <label>Email *<input name="email" type="email" autocomplete="email" required></label>
 <label>Phone *<input name="phone" type="tel" autocomplete="tel" required></label>
 <label>City / State<input name="city" autocomplete="address-level2"></label>
 </div></fieldset>
 <fieldset class="apply-section"><legend>Role & experience</legend><div class="form-grid">
 <label class="full">Applied role *<input name="role" required readonly value="${escapeHtml(role)}"></label>
 <label>Education *<input name="education" required></label>
 <label>Experience level<select name="experience"><option>Fresher</option><option>0&ndash;1 year</option><option>1&ndash;3 years</option><option>3+ years</option></select></label>
 <label>Preferred work mode<select name="workMode"><option>Office</option><option>Hybrid</option><option>Remote</option></select></label>
 <label>Availability<input name="availability" placeholder="Immediate / notice period"></label>
 <label class="full">Skills *<input name="skills" required placeholder="Relevant skills"></label>
 </div></fieldset>
 <fieldset class="apply-section"><legend>Supporting information</legend><div class="form-grid">
 <label class="full">Portfolio / LinkedIn<input name="portfolio" type="url" placeholder="https://"></label>
 <label class="full">Resume *<input name="resume" type="file" required accept=".pdf,.doc,.docx" aria-describedby="resumeHelp"><span class="field-hint" id="resumeHelp">PDF, DOC or DOCX &middot; Maximum file size: 5 MB</span></label>
 <label class="full">Short message<textarea name="message" rows="3" placeholder="Anything else you would like us to know?"></textarea></label>
 </div></fieldset>
 <label class="consent"><input type="checkbox" name="consent" required><span>I consent to processing my application data for recruitment.</span></label>
 </div>
 <footer class="apply-footer"><button type="submit" class="button full-button">Submit application &rarr;</button><div class="form-message" id="applyMessage" role="status" aria-live="polite"></div></footer>
 </form></div>`;
 const background=[...document.body.children].map(el=>[el,el.inert]);
 const previousOverflow=document.body.style.overflow;
 const closeApply=()=>{if(!modal.isConnected)return;modal.remove();document.body.style.overflow=previousOverflow;background.forEach(([el,inert])=>el.inert=inert);if(previousFocus?.isConnected)previousFocus.focus()};
 document.body.appendChild(modal);
 background.forEach(([el])=>el.inert=true);
 document.body.style.overflow="hidden";
 modal.querySelector(".modal-close").onclick=closeApply;
 modal.addEventListener("click",e=>{if(e.target===modal)closeApply()});
 modal.addEventListener("keydown",e=>{
  if(e.key==="Escape"){e.preventDefault();closeApply();return}
  if(e.key!=="Tab")return;
  const controls=[...modal.querySelectorAll('button:not(:disabled),input,select,textarea')];
  const first=controls[0],last=controls[controls.length-1];
  if(e.shiftKey&&(document.activeElement===first||document.activeElement===modal.querySelector(".apply-modal"))){e.preventDefault();last.focus()}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
 });
 modal.querySelector(".apply-modal").focus();
//  $("#applyForm",modal).addEventListener("submit",async e=>{e.preventDefault();const btn=e.currentTarget.querySelector("button[type=submit]")||e.currentTarget.querySelector(".full-button");btn.disabled=true;try{const data=await api("/api/applications",{method:"POST",body:new FormData(e.currentTarget)});message("applyMessage",data.message);e.currentTarget.reset();setTimeout(()=>modal.remove(),1800)}catch(err){message("applyMessage",err.message,true)}finally{btn.disabled=false}});

$("#applyForm", modal).addEventListener("submit", async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const btn = form.querySelector(".full-button");

  btn.disabled = true;
  btn.textContent = "Submitting application...";
  message("applyMessage", "");

  try {
    const data = await api("/api/applications", {
      method: "POST",
      body: new FormData(form)
    });

    message("applyMessage", data.message || "Application submitted successfully.");

    form.reset();

    setTimeout(closeApply, 1800);
  } catch (err) {
    message("applyMessage", err.message, true);
  } finally {
    if (btn.isConnected) {btn.disabled = false;btn.textContent = "Submit application \u2192";}
  }
});

}

$("#enquiryForm").addEventListener("submit", async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const btn = form.querySelector("button[type=submit]");

  btn.disabled = true;
  message("enquiryMessage", "");

  try {
    const b = formObject(form);
    b.consent = $('[name="consent"]', form).checked;

    const d = await api("/api/enquiries", {
      method: "POST",
      body: JSON.stringify(b)
    });

    message("enquiryMessage", d.message);
    form.reset();
    toast("Enquiry sent successfully");
  } catch (err) {
    message("enquiryMessage", err.message, true);
  } finally {
    btn.disabled = false;
  }
});

$("#adminLogin").addEventListener("submit",async e=>{e.preventDefault();const btn=e.currentTarget.querySelector("button");btn.disabled=true;try{const d=await api("/api/admin/login",{method:"POST",body:JSON.stringify(formObject(e.currentTarget))});adminToken=d.token;sessionStorage.setItem("markAdminToken",adminToken);sessionStorage.setItem("markAdminRole","admin");location.assign("/admin.html")}catch(err){message("adminLoginMessage",err.message,true)}finally{btn.disabled=false}});
$("#adminLogout").addEventListener("click",()=>{adminToken="";sessionStorage.removeItem("markAdminToken");sessionStorage.removeItem("markAdminRole");$("#adminPanel").hidden=true;$("#adminLoginWrap").hidden=false;document.dispatchEvent(new Event("admin:signed-out"));toast("Signed out")});
async function showAdmin(){
 try{
  $("#adminLoginWrap").hidden=true;$("#adminPanel").hidden=false;$("#adminWelcome").textContent="Signed in — job listings only";
  await loadAdminJobs();
 }catch(err){if(err.message.includes("sign in")){$("#adminPanel").hidden=true;$("#adminLoginWrap").hidden=false}toast(err.message)}
}

async function loadAdminJobs() {
  const box = document.querySelector("#adminJobsList");
  if (!box) return;

  try {
    const jobs = await api("/api/admin/jobs");

    if (!jobs.length) {
      box.innerHTML = "<p>No jobs found.</p>";
      return;
    }

    box.innerHTML = jobs.map(job => `
      <article class="record">
        <b>${escapeHtml(job.title)}</b>
        <small>
          ${escapeHtml(job.department || "General")}
          · ${escapeHtml(job.location || "Location not specified")}
        </small>
        <button
          type="button"
          class="button"
          data-delete-job="${escapeHtml(job.id)}">
          Delete
        </button>
      </article>
    `).join("");

    box.querySelectorAll("[data-delete-job]").forEach(button => {
      button.addEventListener("click", async () => {
        const id = button.dataset.deleteJob;

        if (!confirm("Are you sure you want to delete this job?")) {
          return;
        }

        button.disabled = true;

        try {
          const result = await api(
            `/api/admin/jobs/${encodeURIComponent(id)}`,
            { method: "DELETE" }
          );

          toast(result.message);
          await loadAdminJobs();
          await loadJobs();
          await showAdmin();
        } catch (err) {
          toast(err.message);
          button.disabled = false;
        }
      });
    });
  } catch (err) {
    box.textContent = err.message;
  }
}

async function loadRecords(){
 const [apps,enqs]=await Promise.all([api("/api/admin/applications"),api("/api/admin/enquiries")]);
 $("#adminApplications").innerHTML=apps.length?apps.slice(0,12).map(a=>recordHtml(a,"applications")).join(""):'<p class="empty-state">No applications yet.</p>';
 $("#adminEnquiries").innerHTML=enqs.length?enqs.slice(0,12).map(a=>recordHtml(a,"enquiries")).join(""):'<p class="empty-state">No enquiries yet.</p>';
 $$("[data-record-status]").forEach(sel=>sel.addEventListener("change",async()=>{try{await api(`/api/admin/${sel.dataset.kind}/${sel.dataset.id}`,{method:"PATCH",body:JSON.stringify({status:sel.value})});toast("Status updated")}catch(e){toast(e.message)}}));
 $$("[data-resume]").forEach(btn=>btn.addEventListener("click",async()=>{try{const r=await fetch(`/api/admin/resume/${btn.dataset.resume}`,{headers:{Authorization:`Bearer ${adminToken}`}});if(!r.ok)throw new Error("Resume unavailable");const blob=await r.blob();const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="resume";a.click();URL.revokeObjectURL(a.href)}catch(e){toast(e.message)}}));
}
function recordHtml(a,kind){
 const statuses=kind==="applications"?["New","Under Review","Shortlisted","Interview","Selected","Not Selected","On Hold"]:["New","Under Review","Contacted","Closed"];
 return `<article class="record"><b>${escapeHtml(a.name)} — ${escapeHtml(kind==="applications"?a.role:a.service||"General enquiry")}</b><small>${escapeHtml(a.email)} · ${escapeHtml(new Date(a.createdAt).toLocaleDateString())} · ${escapeHtml(a.phone||"")}</small><div class="record-controls"><select aria-label="Update status" data-record-status data-kind="${kind}" data-id="${a.id}">${statuses.map(s=>`<option ${a.status===s?"selected":""}>${s}</option>`).join("")}</select>${kind==="applications"&&a.resume?`<button data-resume="${a.id}">Download resume</button>`:""}</div></article>`;
}
// $("#jobCreateForm").addEventListener("submit",async e=>{e.preventDefault();const btn=e.currentTarget.querySelector("button");btn.disabled=true;try{const d=await api("/api/admin/jobs",{method:"POST",body:JSON.stringify(formObject(e.currentTarget))});message("jobCreateMessage",d.message);e.currentTarget.reset();loadJobs();showAdmin()}catch(err){message("jobCreateMessage",err.message,true)}finally{btn.disabled=false}});

$("#jobCreateForm").addEventListener("submit", async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const btn = form.querySelector("button");
  btn.disabled = true;

  try {
    const d = await api("/api/admin/jobs", {
      method: "POST",
      body: JSON.stringify(formObject(form))
    });

    message("jobCreateMessage", d.message);
    form.reset();
    await loadJobs();
    await showAdmin();

  } catch (err) {
    message("jobCreateMessage", err.message, true);
  } finally {
    btn.disabled = false;
  }
});

$$("[data-export]").forEach(b=>b.addEventListener("click",async()=>{try{const r=await fetch(`/api/admin/export/${b.dataset.export}.csv`,{headers:{Authorization:`Bearer ${adminToken}`}});if(!r.ok)throw new Error("Export failed");const blob=await r.blob();const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`${b.dataset.export}.csv`;a.click();URL.revokeObjectURL(a.href)}catch(e){toast(e.message)}}));
loadJobs();
if(adminToken){sessionStorage.setItem("markAdminRole","admin");showAdmin().catch(()=>{adminToken="";sessionStorage.removeItem("markAdminToken");sessionStorage.removeItem("markAdminRole")})}

const TEAM_FALLBACK_PHOTO="/images/team-placeholder.svg";
function teamPhotoUrl(photo){
 return typeof photo==="string"&&(/^\/images\/[a-zA-Z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(photo)||/^\/team-photos\/[a-f0-9-]{36}\.webp$/.test(photo))?photo:TEAM_FALLBACK_PHOTO;
}
function applyTeamPhotoFallbacks(root){
 $$("img[data-team-photo]",root).forEach(img=>img.addEventListener("error",()=>{img.src=TEAM_FALLBACK_PHOTO},{once:true}));
}
let teamLoadVersion=0;
async function loadTeam() {
 const teamList=$("#teamList");
 if(!teamList)return;
 const version=++teamLoadVersion;
 try{
  const response=await fetch("/api/team",{cache:"no-store"});
  if(!response.ok)throw new Error("Failed to load team data");
  const team=(await response.json()).filter(member=>member.active!==false);
  if(version!==teamLoadVersion)return;
  let showAll=false;
  function renderTeam(){
   if(!team.length){teamList.innerHTML='<p class="empty-state">Team profiles will be available soon.</p>';return}
   const members=showAll?team:team.slice(0,4);
   teamList.innerHTML=`<div class="team-grid">${members.map(member=>`<article class="team-card">
    <img src="${escapeHtml(teamPhotoUrl(member.photo))}" alt="${escapeHtml(member.name)}" class="team-photo" data-team-photo width="100" height="100" loading="lazy">
    <h3>${escapeHtml(member.name)}</h3><p><strong>${escapeHtml(member.role)}</strong>${member.department?`<span class="team-department">${escapeHtml(member.department)}</span>`:""}</p>
    <p>${escapeHtml(member.bio||"")}</p>
    ${member.skills?.length?`<p>Skills: ${escapeHtml(member.skills.join(", "))}</p>`:""}
    ${member.linkedin&&/^https:\/\/(www\.)?linkedin\.com\//i.test(member.linkedin)?`<a href="${escapeHtml(member.linkedin)}" target="_blank" rel="noopener noreferrer">View LinkedIn Profile &nearr;</a>`:""}
   </article>`).join("")}</div>${team.length>4?`<div class="team-more-wrap"><button type="button" id="teamMoreBtn" class="button" aria-expanded="${showAll}">${showAll?"See Less &uarr;":"See More &darr;"}</button></div>`:""}`;
   applyTeamPhotoFallbacks(teamList);
   const moreBtn=$("#teamMoreBtn");
   if(moreBtn)moreBtn.addEventListener("click",()=>{showAll=!showAll;renderTeam();$("#teamMoreBtn")?.focus()});
  }
  renderTeam();
 }catch(error){if(version!==teamLoadVersion)return;console.error("Team loading error:",error);teamList.textContent="Team profiles could not be loaded. Please try again later."}
}
loadTeam();
