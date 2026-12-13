import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const here = path.dirname(fileURLToPath(import.meta.url));
app.use(express.json({ limit: "12mb" }));
app.use(express.static(path.join(here, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.ANTHROPIC_API_KEY) });
});

app.post("/api/analyze", async (req, res) => {
  try {
    const { images, denomination, year, mintmark, notes } = req.body || {};
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({ error: "The app is online, but AI analysis is not enabled yet. Add your Anthropic API key in Render Environment settings as ANTHROPIC_API_KEY." });
    }
    if (!Array.isArray(images) || images.length === 0) {
      return res.status(400).json({ error: "Add at least one clear coin photo." });
    }
    const valid = images.filter(x => x && /^image\/(jpeg|png|webp|gif)$/.test(x.mediaType || "") && typeof x.data === "string" && x.data.length < 7000000);
    if (!valid.length) return res.status(400).json({ error: "The photo format or size is not supported. Use a JPG, PNG, or WebP image under about 5 MB." });

    const content = valid.map(x => ({
      type: "image",
      source: { type: "base64", media_type: x.mediaType, data: x.data }
    }));
    content.push({ type: "text", text:
      "Examine this United States coin carefully. User-provided details: denomination=" + (denomination || "unknown") +
      "; year=" + (year || "unknown") + "; mintmark=" + (mintmark || "unknown") +
      "; notes=" + (notes || "none") + ".\n\n" +
      "Return a practical collector report with: (1) likely identification, (2) visible date and mintmark reading, (3) possible varieties/errors worth checking and the exact visible evidence needed, (4) whether apparent doubling looks like hub doubling, machine doubling, damage, or is inconclusive, (5) visible condition observations without assigning a certified grade, (6) next photo or magnification needed, and (7) a cautious value discussion only if identification and condition support it. Never invent a variety, grade, rarity, or market price. Clearly separate confirmed visual observations from possibilities. A photograph cannot authenticate a coin or establish a precise grade or value. Recommend comparison with reputable references and professional attribution for potentially valuable varieties."
    });
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 1800, messages: [{ role: "user", content }] })
    });
    const payload = await response.json();
    if (!response.ok) {
      const message = payload?.error?.message || "The coin analysis provider returned an error.";
      return res.status(502).json({ error: message });
    }
    const report = (payload.content || []).filter(x => x.type === "text").map(x => x.text).join("\n");
    res.json({ report });
  } catch (error) {
    console.error("Analysis request failed:", error?.message || "unknown error");
    res.status(500).json({ error: "Analysis failed. Check the photos and try again." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, "0.0.0.0", () => console.log("Coincheck listening on " + port));
