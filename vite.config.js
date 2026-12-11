import { defineConfig } from "vite";
import fs from "node:fs";
import dotenv from "dotenv";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Saat `npm run dev`, layani POST /api/copilot dengan logika yang sama
// seperti serverless function di api/copilot.js (yang dipakai di Vercel).
const copilotDevApi = () => ({
  name: "copilot-dev-api",
  configureServer(server) {
    server.middlewares.use("/api/copilot", async (req, res) => {
      const send = (status, data) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(data));
      };
      if (req.method !== "POST") return send(405, { error: "Method not allowed" });

      let raw = "";
      for await (const chunk of req) raw += chunk;

      try {
        // Baca .env tiap permintaan, supaya key yang baru diganti langsung terpakai
        const env = fs.existsSync(".env") ? dotenv.parse(fs.readFileSync(".env")) : {};
        const { askGemini } = await server.ssrLoadModule("/api/_gemini.js");
        const { status, data } = await askGemini(
          JSON.parse(raw || "{}"),
          env.GEMINI_API_KEY || process.env.GEMINI_API_KEY
        );
        send(status, data);
      } catch (error) {
        console.error("Gemini error:", error);
        send(502, { error: "Gagal menghubungi Gemini." });
      }
    });
  },
});

// https://vitejs.dev/config
export default defineConfig({
  plugins: [react(), tailwindcss(), copilotDevApi()],
});
