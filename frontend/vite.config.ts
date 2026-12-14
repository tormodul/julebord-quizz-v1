import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// GitHub Pages serves the site at /julebord-quizz-v1/ (design.md §2)
export default defineConfig({
  base: "/julebord-quizz-v1/",
  plugins: [react(), tailwindcss()],
  server: { port: 5173, fs: { allow: [".."] } }, // ../shared and ../images
});
