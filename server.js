require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const UPLOADS = path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, "uploads"));
const JWT_SECRET = process.env.JWT_SECRET || "local-development-secret-change-before-deploy";
if (process.env.NODE_ENV === "production" && (
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD === "ChangeThisPassword123!" ||
  !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || /^(replace_this|local-development)/.test(process.env.JWT_SECRET)
)) throw new Error("Set ADMIN_EMAIL, a non-default ADMIN_PASSWORD, and a random JWT_SECRET of at least 32 characters before running in production.");
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 250, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));
// Uploaded resumes stay private and are served only by the authorised resume route.

function filePath(name) { return path.join(DATA, name + ".json"); }
function readDb(name) {
  try { return JSON.parse(fs.readFileSync(filePath(name), "utf8")); }
  catch { return []; }
}
function writeDb(name, rows) {
  const temp = filePath(name) + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(rows, null, 2), "utf8");
  fs.renameSync(temp, filePath(name));
}
function clean(v, max = 3000) { return String(v ?? "").trim().slice(0, max); }
function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (!["admin", "hr", "manager"].includes(payload.role)) throw new Error("invalid role");
    req.admin = payload; next();
  } catch { res.status(401).json({ message: "Please sign in to continue." }); }
}
function requireRole(...roles) {
  return (req, res, next) => roles.includes(req.admin?.role)
    ? next()
    : res.status(403).json({ message: "Your account does not have access to this area." });
}
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOADS),
  filename: (_, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
});
const upload = multer({
  storage, limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, [".pdf", ".doc", ".docx"].includes(ext));
  }
});

app.get("/api/health", (_, res) => res.json({ ok: true }));
app.get("/api/jobs", (_, res) => res.json(readDb("jobs").filter(j => j.published !== false)));
app.get("/api/projects", (_, res) => res.json(readDb("projects")));
// Register specific team routes before the generic admin status PATCH route.
app.use(require("./lib/team")({ auth: (req, res, next) => auth(req, res, () => requireRole("admin")(req, res, next)), dataDirectory: DATA, uploadsDirectory: UPLOADS, writeDb }));

app.post("/api/enquiries", (req, res) => {
  const body = req.body || {};
  const name = clean(body.name, 120), email = clean(body.email, 180);
  if (!name || !validEmail(email) || !clean(body.details, 20)) {
    return res.status(400).json({ message: "Please enter your name, a valid email and project details." });
  }
  const rows = readDb("enquiries");
  const record = {
    id: crypto.randomUUID(), name, email, phone: clean(body.phone, 40),
    service: clean(body.service, 120), budget: clean(body.budget, 80),
    details: clean(body.details, 3000), contactMethod: clean(body.contactMethod, 80),
    consent: body.consent === true, status: "New", notes: "", createdAt: new Date().toISOString()
  };
  rows.unshift(record); writeDb("enquiries", rows);
  res.status(201).json({ message: "Thank you! Your enquiry has been received." });
});

app.post("/api/applications", (req, res, next) => {
  upload.single("resume")(req, res, err => {
    if (err) return res.status(400).json({ message: err.code === "LIMIT_FILE_SIZE" ? "Resume must be 5 MB or smaller." : "Upload a PDF, DOC or DOCX resume." });
    const b = req.body || {};
    const name = clean(b.name, 120), email = clean(b.email, 180), phone = clean(b.phone, 40);
    if (!name || !validEmail(email) || !/^[+()\d\s-]{8,20}$/.test(phone) || b.consent !== "on") {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(400).json({ message: "Complete required fields, use a valid email/phone and accept the privacy consent." });
    }
    const rows = readDb("applications");
    rows.unshift({
      id: crypto.randomUUID(), name, email, phone, city: clean(b.city, 100),
      role: clean(b.role, 150), education: clean(b.education, 150), experience: clean(b.experience, 100),
      skills: clean(b.skills, 500), workMode: clean(b.workMode, 50), availability: clean(b.availability, 100),
      portfolio: clean(b.portfolio, 300), message: clean(b.message, 1500),
      resume: req.file ? path.basename(req.file.path) : "", status: "New", notes: "",
      createdAt: new Date().toISOString()
    });
    writeDb("applications", rows);
    res.status(201).json({ message: "Application submitted successfully." });
  });
});

app.post("/api/admin/login", async (req, res) => {
  const email = clean(req.body?.email, 180).toLowerCase();
  const password = String(req.body?.password || "");
  const requestedRole = clean(req.body?.role || "admin", 20).toLowerCase();
  const credentials = {
    admin: { email: process.env.ADMIN_EMAIL || "admin@markdigitech.com", password: process.env.ADMIN_PASSWORD || "ChangeThisPassword123!" },
    hr: { email: process.env.HR_EMAIL, password: process.env.HR_PASSWORD },
    manager: { email: process.env.MANAGER_EMAIL, password: process.env.MANAGER_PASSWORD }
  }[requestedRole];
  const configured = credentials?.email && credentials?.password;
  const match = configured && email === String(credentials.email).toLowerCase() && await bcrypt.compare(password, await bcrypt.hash(String(credentials.password), 10));
  if (!match) return res.status(401).json({ message: "Email or password is incorrect." });
  const token = jwt.sign({ role: requestedRole, email }, JWT_SECRET, { expiresIn: "8h" });
  res.json({ token, email, role: requestedRole, message: "Signed in successfully." });
});
app.get("/api/auth/me", auth, (req, res) => res.json({ email: req.admin.email, role: req.admin.role }));
app.get("/api/admin/overview", auth, requireRole("admin", "manager"), (req, res) => {
  const jobs = readDb("jobs"), applications = readDb("applications"), enquiries = readDb("enquiries");
  const recentRecords = req.admin.role === "manager"
    ? enquiries.map(item => ({...item, type: "Enquiry"}))
    : [...applications.map(item => ({...item, type: "Application"})), ...enquiries.map(item => ({...item, type: "Enquiry"}))];
  res.json({ jobs: jobs.filter(j => j.published !== false).length, applications: applications.filter(a => a.status === "New").length,
    enquiries: enquiries.filter(e => e.status === "New").length, recent: recentRecords.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,8) });
});
app.get("/api/admin/applications", auth, requireRole("admin", "hr"), (_, res) => res.json(readDb("applications").map(a => ({...a, resumeUrl: a.resume ? null : null}))));
app.get("/api/admin/enquiries", auth, requireRole("admin", "manager"), (_, res) => res.json(readDb("enquiries")));
app.patch("/api/admin/:kind/:id", auth, (req, res, next) => {
  if (req.params.kind === "applications") return requireRole("admin", "hr")(req, res, next);
  if (req.params.kind === "enquiries") return requireRole("admin", "manager")(req, res, next);
  next();
}, (req, res) => {
  const kind = req.params.kind;
  if (!["applications", "enquiries"].includes(kind)) return res.status(400).json({message:"Invalid record type."});
  const rows = readDb(kind), item = rows.find(x => x.id === req.params.id);
  if (!item) return res.status(404).json({message:"Record not found."});
  const allowed = ["New", "Under Review", "Shortlisted", "Interview", "Selected", "Not Selected", "On Hold", "Contacted", "Closed"];
  if (req.body.status && allowed.includes(req.body.status)) item.status = req.body.status;
  if (req.body.notes !== undefined) item.notes = clean(req.body.notes, 1500);
  writeDb(kind, rows); res.json({message:"Record updated.", item});
});
app.get("/api/admin/resume/:id", auth, requireRole("admin", "hr"), (req, res) => {
  const item = readDb("applications").find(a => a.id === req.params.id);
  if (!item?.resume) return res.status(404).json({message:"Resume not found."});
  const p = path.join(UPLOADS, path.basename(item.resume));
  if (!fs.existsSync(p)) return res.status(404).json({message:"Resume file is unavailable."});
  res.download(p, item.resume);
});
app.post("/api/admin/jobs", auth, requireRole("admin", "hr"), (req, res) => {
  const b = req.body || {};
  if (!clean(b.title, 150) || !clean(b.department, 100) || !clean(b.description, 2500)) return res.status(400).json({message:"Job title, department and description are required."});
  const rows = readDb("jobs");
  const item = { id: crypto.randomUUID(), title: clean(b.title,150), type: clean(b.type,80), department: clean(b.department,100),
    location: clean(b.location,120), workMode: clean(b.workMode,50), openings: clean(b.openings,20), eligibility: clean(b.eligibility,250),
    skills: clean(b.skills,500), responsibilities: clean(b.responsibilities,1500), compensation: clean(b.compensation,100),
    deadline: clean(b.deadline,30), description: clean(b.description,2500), published: true, createdAt: new Date().toISOString() };
  rows.unshift(item); writeDb("jobs", rows); res.status(201).json({message:"Job published.", item});
});

app.get("/api/admin/jobs", auth, requireRole("admin", "hr", "manager"), (req, res) => {
  const jobs = readDb("jobs");
  res.json(req.admin.role === "manager" ? jobs.filter(job => job.published !== false) : jobs);
});

app.post("/api/admin/jobs", auth, requireRole("admin", "hr"), (req, res) => {
  const b = req.body || {};

  if (
    !clean(b.title, 150) ||
    !clean(b.department, 100) ||
    !clean(b.description, 2500)
  ) {
    return res.status(400).json({
      message: "Job title, department and description are required."
    });
  }

  const rows = readDb("jobs");

  const item = {
    id: crypto.randomUUID(),
    title: clean(b.title, 150),
    type: clean(b.type, 80),
    department: clean(b.department, 100),
    location: clean(b.location, 120),
    workMode: clean(b.workMode, 50),
    openings: clean(b.openings, 20),
    eligibility: clean(b.eligibility, 250),
    skills: clean(b.skills, 500),
    responsibilities: clean(b.responsibilities, 1500),
    compensation: clean(b.compensation, 100),
    deadline: clean(b.deadline, 30),
    description: clean(b.description, 2500),
    published: true,
    createdAt: new Date().toISOString()
  };

  rows.unshift(item);
  writeDb("jobs", rows);

  res.status(201).json({
    message: "Job published.",
    item
  });
});

app.get("/api/admin/jobs", auth, requireRole("admin", "hr", "manager"), (req, res) => {
  const jobs = readDb("jobs");
  res.json(req.admin.role === "manager" ? jobs.filter(job => job.published !== false) : jobs);
});


app.patch("/api/admin/jobs/:id", auth, requireRole("admin", "hr"), (req, res) => {
  const rows = readDb("jobs");
  const job = rows.find(j => j.id === req.params.id);

  if (!job) {
    return res.status(404).json({ message: "Job not found." });
  }

  if (typeof req.body.published === "boolean") {
    job.published = req.body.published;
  }

  writeDb("jobs", rows);
  res.json({ message: "Job updated." });
});

app.delete("/api/admin/jobs/:id", auth, requireRole("admin", "hr"), (req, res) => {
  const rows = readDb("jobs");
  const index = rows.findIndex(j => j.id === req.params.id);

  if (index === -1) {
    return res.status(404).json({ message: "Job not found." });
  }

  rows.splice(index, 1);
  writeDb("jobs", rows);

  res.json({ message: "Job deleted successfully." });
});

app.get("/api/admin/export/:kind.csv", auth, (req, res, next) => {
  if (req.params.kind === "applications") return requireRole("admin", "hr")(req, res, next);
  if (req.params.kind === "enquiries") return requireRole("admin", "manager")(req, res, next);
  next();
}, (req, res) => {
  const kind = req.params.kind;
  if (!["applications","enquiries"].includes(kind)) return res.status(400).end();
  const rows = readDb(kind);
  const keys = rows.length ? Object.keys(rows[0]).filter(k => !["resume"].includes(k)) : [];
  const csv = [keys.join(","), ...rows.map(row => keys.map(k => `"${String(row[k] ?? "").replace(/"/g,'""')}"`).join(","))].join("\r\n");
  res.setHeader("Content-Type","text/csv; charset=utf-8");
  res.setHeader("Content-Disposition",`attachment; filename="${kind}.csv"`);
  res.send(csv);
});
app.get("*", (_, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
if (require.main === module) app.listen(PORT, () => console.log(`Mark Technologies website running at http://localhost:${PORT}`));
module.exports = app;
