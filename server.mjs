import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const here = path.dirname(fileURLToPath(import.meta.url));
app.use(express.json({ limit: "12mb" }));
app.use(express.static(path.join(here, "public")));

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    provider: "Google Gemini",
    model: GEMINI_MODEL
  });
});

app.post("/api/analyze", async (req, res) => {
  try {
    const { images, denomination, year, mintmark, notes } = req.body || {};
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: "Coincheck is online, but image analysis is not connected yet. Add a Google AI Studio key in Render as GEMINI_API_KEY."
      });
    }
    if (!Array.isArray(images) || images.length === 0) {
      return res.status(400).json({ error: "Add at least one clear coin photo." });
    }
    const valid = images.slice(0, 2).filter(x =>
      x &&
      /^image\/(jpeg|png|webp)$/.test(x.mediaType || "") &&
      typeof x.data === "string" &&
      x.data.length > 0 &&
      x.data.length < 7000000
    );
    if (!valid.length) {
      return res.status(400).json({
        error: "The photo format or size is not supported. Use a JPG, PNG, or WebP image."
      });
    }

    const prompt =
      "Examine the supplied photograph(s) of this United States coin carefully. User-provided details: denomination=" + (denomination || "unknown") +
      "; year=" + (year || "unknown") + "; mintmark=" + (mintmark || "unknown") +
      "; notes=" + (notes || "none") + ".\n\n" +
      "Return a practical collector report with: (1) likely identification, (2) visible date and mintmark reading, (3) possible varieties/errors worth checking and the exact visible evidence needed, (4) whether apparent doubling looks like hub doubling, machine doubling, damage, or is inconclusive, (5) visible condition observations without assigning a certified grade, (6) next photo or magnification needed, and (7) a cautious value discussion only if identification and condition support it. Never invent a variety, grade, rarity, or market price. Clearly separate confirmed visual observations from possibilities. A photograph cannot authenticate a coin or establish a precise grade or value. Recommend comparison with reputable references and professional attribution for potentially valuable varieties.";

    const parts = [
      { text: prompt },
      ...valid.map(x => ({
        inline_data: {
          mime_type: x.mediaType,
          data: x.data
        }
      }))
    ];

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(GEMINI_MODEL) + ":generateContent",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { maxOutputTokens: 1800, temperature: 0.2 }
        })
      }
    );

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const providerMessage = payload?.error?.message || "Google Gemini returned an error.";
      console.error("Gemini API error:", response.status, providerMessage);
      if (response.status === 429) {
        return res.status(429).json({
          error: "Google's free usage limit was reached. Wait and try again later. No payment is required to keep using Coincheck within an available free quota."
        });
      }
      if (response.status === 401 || response.status === 403) {
        return res.status(502).json({
          error: "Google did not accept the API key or this project is not eligible for Gemini API access. Check the key and AI Studio project status."
        });
      }
      return res.status(502).json({ error: providerMessage });
    }

    const report = (payload.candidates?.[0]?.content?.parts || [])
      .filter(part => typeof part.text === "string")
      .map(part => part.text)
      .join("\n")
      .trim();

    if (!report) {
      return res.status(502).json({
        error: "Gemini returned no readable analysis. Try a clearer photo of the coin."
      });
    }
    res.json({ report });
  } catch (error) {
    console.error("Analysis request failed:", error?.message || "unknown error");
    res.status(500).json({ error: "Analysis failed. Check the photos and try again." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, "0.0.0.0", () => console.log("Coincheck listening on " + port));
