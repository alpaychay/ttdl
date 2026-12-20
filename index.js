const express = require("express");
const { Readable } = require("stream");
const app = express();

const TIKTOK_HOSTS = ["tiktok.com", "vm.tiktok.com", "vt.tiktok.com", "www.tiktok.com", "m.tiktok.com"];

function isTikTokUrl(input) {
  try {
    const u = new URL(input);
    return ["http:", "https:"].includes(u.protocol) &&
      TIKTOK_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
  } catch {
    return false;
  }
}

// Ambil metadata dari provider pihak ketiga (tikwm).
async function getMedia(url) {
  const res = await fetch("https://www.tikwm.com/api/?hd=1&url=" + encodeURIComponent(url), {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) throw new Error("Provider error " + res.status);
  const json = await res.json();
  if (json.code !== 0 || !json.data) throw new Error(json.msg || "Media tidak ditemukan");
  const d = json.data;
  const abs = (p) => (p && p.startsWith("http") ? p : p ? "https://www.tikwm.com" + p : null);
  return {
    id: d.id,
    title: d.title,
    author: { username: d.author?.unique_id, nickname: d.author?.nickname },
    duration: d.duration,
    cover: abs(d.cover),
    video: abs(d.hdplay || d.play),
    videoWatermark: abs(d.wmplay),
    audio: abs(d.music),
    images: (d.images || []).map(abs),
    isPhotoPost: (d.images || []).length > 0,
  };
}

function validate(req, res) {
  const url = req.query.url;
  if (!url || !isTikTokUrl(url)) {
    res.status(400).json({ error: "Parameter 'url' harus link TikTok yang valid" });
    return null;
  }
  return url;
}

app.get("/", (req, res) => {
  res.json({
    endpoints: {
      info: "/api/tiktok?url=<link>",
      download: "/api/download?url=<link>&type=video|audio|image&index=0",
    },
  });
});

// Info media
app.get("/api/tiktok", async (req, res) => {
  const url = validate(req, res);
  if (!url) return;
  try {
    res.json({ success: true, data: await getMedia(url) });
  } catch (e) {
    res.status(502).json({ success: false, error: e.message });
  }
});

// Download file (di-stream, bukan open proxy: sumber selalu dari hasil getMedia)
app.get("/api/download", async (req, res) => {
  const url = validate(req, res);
  if (!url) return;
  const type = req.query.type || "video";
  const index = Number(req.query.index || 0);

  try {
    const m = await getMedia(url);
    let target, ext, mime;
    if (type === "video") [target, ext, mime] = [m.video, "mp4", "video/mp4"];
    else if (type === "audio") [target, ext, mime] = [m.audio, "mp3", "audio/mpeg"];
    else if (type === "image") [target, ext, mime] = [m.images[index], "jpg", "image/jpeg"];
    else return res.status(400).json({ error: "type harus video, audio, atau image" });

    if (!target) return res.status(404).json({ error: `Media '${type}' tidak tersedia untuk link ini` });

    const file = await fetch(target, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!file.ok || !file.body) throw new Error("Gagal mengunduh file");

    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Disposition", `attachment; filename="tiktok_${m.id}${type === "image" ? "_" + index : ""}.${ext}"`);
    Readable.fromWeb(file.body).pipe(res);
  } catch (e) {
    res.status(502).json({ success: false, error: e.message });
  }
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Server di http://localhost:${port}`));
}

module.exports = app;
