const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");
const sharp = require("sharp");

// Reuse the site's JSON persistence and JWT authentication. No migration is
// needed: legacy numeric IDs and records without `active` remain supported.
module.exports = function teamRoutes({ auth, dataDirectory, uploadsDirectory, writeDb }) {
  const router = express.Router();
  const photoDirectory = path.join(uploadsDirectory, "team");
  fs.mkdirSync(photoDirectory, { recursive: true });
  const fallback = "/images/team-placeholder.svg";
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 12, fieldSize: 12000 },
    fileFilter: (_, file, done) => {
      const formats = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
      if (formats[path.extname(file.originalname).toLowerCase()] !== file.mimetype) {
        return done(new Error("Choose a JPG, PNG or WebP image."));
      }
      done(null, true);
    }
  }).single("photo");

  function readTeam() {
    const file = path.join(dataDirectory, "team.json");
    if (!fs.existsSync(file)) return [];
    const rows = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(rows)) throw new Error("Invalid team data");
    return rows;
  }
  function safePhoto(value) {
    if (typeof value !== "string") return fallback;
    // Existing local images and server-generated photos only; no remote fetches.
    if (/^\/images\/[a-zA-Z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(value)) return value;
    if (/^\/team-photos\/[a-f0-9-]{36}\.webp$/.test(value)) return value;
    return fallback;
  }
  function memberView(member, admin = false) {
    const view = {
      id: member.id, name: member.name || "", role: member.role || "",
      department: member.department || "", bio: member.bio || "",
      skills: Array.isArray(member.skills) ? member.skills : [],
      linkedin: member.linkedin || "", photo: safePhoto(member.photo)
    };
    if (admin) Object.assign(view, { active: member.active !== false, createdAt: member.createdAt, updatedAt: member.updatedAt });
    return view;
  }
  function removeOwnedPhoto(photo, remaining) {
    if (!/^\/team-photos\/[a-f0-9-]{36}\.webp$/.test(photo || "")) return;
    if (remaining.some(member => member.photo === photo)) return;
    try { fs.unlinkSync(path.join(photoDirectory, path.basename(photo))); }
    catch (error) { if (error.code !== "ENOENT") console.error("Could not remove replaced team photo:", error.code); }
  }
  const handle = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);
  const noCache = (_, res, next) => { res.set("Cache-Control", "no-store"); next(); };
  const parsePhoto = (req, res, next) => upload(req, res, error => {
    if (error) return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Photo must be 5 MB or smaller." : "Choose one JPG, PNG or WebP image, up to 5 MB." });
    next();
  });

  router.use("/team-photos", express.static(photoDirectory, { dotfiles: "deny", index: false, fallthrough: false, maxAge: "1y", immutable: true }));
  router.get("/api/team", noCache, handle((_, res) => res.json(readTeam().filter(member => member.active !== false).map(member => memberView(member)))));
  router.get("/api/admin/team", auth, noCache, handle((_, res) => res.json(readTeam().map(member => memberView(member, true)))));

  async function saveMember(req, res) {
    const editing = Boolean(req.params.id);
    const body = req.body || {};
    if (editing && !readTeam().some(member => String(member.id) === req.params.id)) {
      return res.status(404).json({ message: "Team member not found." });
    }
    const changes = {};
    const fields = { name: 120, role: 120, department: 100, bio: 800, linkedin: 300 };
    for (const [field, max] of Object.entries(fields)) {
      if (body[field] === undefined && editing) continue;
      if (field === "linkedin" && body[field] === undefined) { changes.linkedin = ""; continue; }
      if (typeof body[field] !== "string" || body[field].trim().length > max) {
        return res.status(400).json({ message: `${field === "role" ? "Designation" : field} must be text of ${max} characters or fewer.` });
      }
      const value = body[field].trim();
      if (field !== "linkedin" && !value) return res.status(400).json({ message: "Name, designation, department and short bio are required." });
      changes[field] = value;
    }
    if (changes.linkedin) {
      try {
        const url = new URL(changes.linkedin);
        if (url.protocol !== "https:" || !["linkedin.com", "www.linkedin.com"].includes(url.hostname) || url.username || url.password || url.port) throw new Error();
        changes.linkedin = url.href;
      } catch { return res.status(400).json({ message: "Use a valid https://www.linkedin.com/ profile URL, or leave it blank." }); }
    }
    if (body.skills !== undefined) {
      if (typeof body.skills !== "string" || body.skills.length > 500) return res.status(400).json({ message: "Skills must be text of 500 characters or fewer." });
      changes.skills = body.skills.split(",").map(skill => skill.trim()).filter(Boolean);
    }
    if (body.active !== undefined) {
      if (![true, false, "true", "false"].includes(body.active)) return res.status(400).json({ message: "Visibility must be true or false." });
      changes.active = body.active === true || body.active === "true";
    }
    if (body.removePhoto !== undefined && ![true, false, "true", "false"].includes(body.removePhoto)) {
      return res.status(400).json({ message: "Invalid photo removal option." });
    }
    let photoBuffer;
    if (req.file) {
      try {
        const image = sharp(req.file.buffer, { limitInputPixels: 20000000, failOn: "warning" });
        const metadata = await image.metadata();
        const expected = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };
        if (metadata.format !== expected[req.file.mimetype] || (metadata.pages || 1) !== 1) throw new Error();
        // Decode and re-encode to remove metadata and reject corrupt/spoofed files.
        photoBuffer = await image.rotate().resize(600, 600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
      } catch { return res.status(400).json({ message: "Photo is invalid, animated, corrupt or too large in dimensions. Use a static JPG, PNG or WebP image (up to 20 megapixels)." }); }
    }
    // Read again after asynchronous image processing so concurrent edits to
    // different members do not overwrite each other's records.
    const rows = readTeam();
    const member = editing ? rows.find(item => String(item.id) === req.params.id) : { id: crypto.randomUUID(), active: true, photo: "", skills: [], createdAt: new Date().toISOString() };
    if (!member) return res.status(404).json({ message: "Team member not found." });
    const oldPhoto = member.photo;
    let newPhoto;
    if (photoBuffer) {
      newPhoto = `/team-photos/${crypto.randomUUID()}.webp`;
      fs.writeFileSync(path.join(photoDirectory, path.basename(newPhoto)), photoBuffer, { flag: "wx" });
      changes.photo = newPhoto;
    } else if (body.removePhoto === true || body.removePhoto === "true") changes.photo = "";
    Object.assign(member, changes, { updatedAt: new Date().toISOString() });
    if (!editing) rows.push(member);
    try { writeDb("team", rows); }
    catch (error) { if (newPhoto) removeOwnedPhoto(newPhoto, []); throw error; }
    if (oldPhoto !== member.photo) removeOwnedPhoto(oldPhoto, rows);
    res.status(editing ? 200 : 201).json({ message: editing ? "Team member updated." : "Team member added.", item: memberView(member, true) });
  }
  router.post("/api/admin/team", auth, parsePhoto, handle(saveMember));
  router.patch("/api/admin/team/:id", auth, parsePhoto, handle(saveMember));
  router.delete("/api/admin/team/:id", auth, handle((req, res) => {
    const rows = readTeam();
    const index = rows.findIndex(member => String(member.id) === req.params.id);
    if (index < 0) return res.status(404).json({ message: "Team member not found." });
    const [member] = rows.splice(index, 1);
    writeDb("team", rows);
    removeOwnedPhoto(member.photo, rows);
    res.json({ message: "Team member deleted." });
  }));
  router.use((error, req, res, next) => {
    if (!req.path.startsWith("/api/") && !req.path.startsWith("/team-photos/")) return next(error);
    console.error("Team request failed:", error.code || error.name);
    res.status(error.status === 404 ? 404 : 500).json({ message: error.status === 404 ? "Photo not found." : "Team information could not be saved or loaded. Please try again." });
  });
  return router;
};
