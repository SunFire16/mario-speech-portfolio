# Mario's Speech & Conversation Workshop Portfolio

Minimalist Star Wars × Inter Milan student portfolio for **Speech and Conversation Workshop** (10 Speeches) with **Mr. David Bertrand** at **UPNFM CURCEI, La Ceiba**.

## Sections (Cover + 10 Speeches)

0. **Home** — Death Star Orbit (Cover, 10-speech index, Kyber theme selector, Vader corridor, Maul saber, Grievous hologram, Inter Milan shirts, UPNFM emblems)
1. **Biography Speech** — Tatooine
2. **Informative Speech** — Coruscant
3. **Entertaining Speech** — Naboo
4. **Demonstrative Speech** — Dagobah
5. **Persuasive Speech** — Mustafar
6. **Special Occasion Speech** — Scarif
7. **Motivational Speech** — Yavin IV
8. **Impromptu Speech** — Utapau
9. **Funeral Speech** — Exegol
10. **Farewell Speech** — Ahch-To

## How to Add & Auto-Compress Videos

1. Drop phone videos into `videos-inbox/` named `01-biography.mp4` through `10-farewell.mp4` (or `.mov`, `.m4v`, etc.).
2. Double-click `COMPRIMIR-Y-PUBLICAR.bat` (or run `node tools/sync-videos.mjs --publish`).
3. `ffmpeg` compresses each video to lightweight H.264/AAC MP4 (`assets/speeches/`), extracts a poster thumbnail, detects portrait vs. landscape aspect ratio, updates `speeches-data.js`, and pushes to GitHub + Vercel.

## Live Site

- Custom Domain: `https://mario-speech.planumsoftware.com`
- Source: `SunFire16/mario-speech-portfolio`
