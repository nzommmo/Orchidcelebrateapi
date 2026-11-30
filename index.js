import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import jwt from "jsonwebtoken";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { read, write } from "./db.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: (process.env.CLIENT_ORIGIN || "").split(",") }));
app.use(express.json({ limit: "1mb" }));

fs.mkdirSync("uploads", { recursive: true });
app.use("/uploads", express.static("uploads"));

// ---------- uploads ----------
const ALLOWED = /\.(jpe?g|png|webp|gif|mp4|webm|mov)$/i;
const upload = multer({
  storage: multer.diskStorage({
    destination: "uploads/",
    filename: (_, f, cb) =>
      cb(null, crypto.randomUUID() + path.extname(f.originalname).toLowerCase()),
  }),
  fileFilter: (_, f, cb) =>
    cb(ALLOWED.test(f.originalname) ? null : new Error("File type not allowed"), ALLOWED.test(f.originalname)),
  limits: { fileSize: 200 * 1024 * 1024 },
});
const removeFile = (url) => {
  if (url?.startsWith("/uploads/"))
    fs.unlink(path.join("uploads", path.basename(url)), () => {});
};

// ---------- auth ----------
const auth = (req, res, next) => {
  try {
    jwt.verify(req.headers.authorization?.split(" ")[1], process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
};
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });
const wishLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });

app.post("/api/admin/login", loginLimiter, (req, res) => {
  if (req.body.password !== process.env.ADMIN_PASSWORD)
    return res.status(401).json({ error: "Wrong password" });
  res.json({ token: jwt.sign({ admin: true }, process.env.JWT_SECRET, { expiresIn: "7d" }) });
});

// ---------- public ----------
app.get("/api/health", (_, res) => res.json({ ok: true }));
app.get("/api/graduate", (_, res) => res.json(read().graduate));
app.get("/api/photos", (_, res) => res.json(read().photos));
app.get("/api/documentary", (_, res) => res.json(read().documentary));
app.get("/api/wishes", (_, res) =>
  res.json(read().wishes.filter((w) => w.approved).map(({ id, name, message }) => ({ id, name, message }))));

app.post("/api/wishes", wishLimiter, (req, res) => {
  const { name, message } = req.body;
  if (!name?.trim() || !message?.trim() || name.length > 60 || message.length > 300)
    return res.status(400).json({ error: "Invalid wish" });
  const db = read();
  db.wishes.push({ id: crypto.randomUUID(), name: name.trim(), message: message.trim(), approved: false, createdAt: Date.now() });
  write(db);
  res.status(201).json({ ok: true });
});

// ---------- admin ----------
app.put("/api/admin/graduate", auth, (req, res) => {
  const db = read(); db.graduate = req.body; write(db); res.json(db.graduate);
});

app.post("/api/admin/photos", auth, upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No image" });
  const db = read();
  const photo = {
    id: crypto.randomUUID(),
    imageUrl: `/uploads/${req.file.filename}`,
    caption: req.body.caption || "",
    message: req.body.message || "",
    collection: req.body.collection === "story" ? "story" : "bouquet",
  };
  db.photos.push(photo); write(db); res.status(201).json(photo);
});
app.put("/api/admin/photos/:id", auth, (req, res) => {
  const db = read();
  const p = db.photos.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: "Not found" });
  p.caption = req.body.caption ?? p.caption;
  p.message = req.body.message ?? p.message;
  write(db); res.json(p);
});
app.delete("/api/admin/photos/:id", auth, (req, res) => {
  const db = read();
  const p = db.photos.find((x) => x.id === req.params.id);
  if (p) removeFile(p.imageUrl);
  db.photos = db.photos.filter((x) => x.id !== req.params.id);
  write(db); res.json({ ok: true });
});
app.put("/api/admin/photos-order", auth, (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids)) return res.status(400).json({ error: "ids required" });
  const db = read();
  const byId = new Map(db.photos.map((p) => [p.id, p]));
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  const rest = db.photos.filter((p) => !ids.includes(p.id));
  db.photos = [...ordered, ...rest];
  write(db);
  res.json({ ok: true });
});

app.put("/api/admin/documentary", auth, (req, res) => {
  const db = read(); db.documentary = req.body; write(db); res.json(db.documentary);
});
app.post("/api/admin/upload", auth, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file" });
  res.json({ url: `/uploads/${req.file.filename}` });
});

app.get("/api/admin/wishes", auth, (_, res) => res.json(read().wishes));
app.patch("/api/admin/wishes/:id", auth, (req, res) => {
  const db = read();
  const w = db.wishes.find((x) => x.id === req.params.id);
  if (!w) return res.status(404).json({ error: "Not found" });
  w.approved = !!req.body.approved; write(db); res.json(w);
});
app.delete("/api/admin/wishes/:id", auth, (req, res) => {
  const db = read(); db.wishes = db.wishes.filter((w) => w.id !== req.params.id);
  write(db); res.json({ ok: true });
});

// ---------- errors ----------
app.use((err, _req, res, _next) => res.status(400).json({ error: err.message }));

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`API on :${PORT}`));