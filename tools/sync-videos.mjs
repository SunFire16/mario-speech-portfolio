#!/usr/bin/env node
/**
 * Automatic video compressor & publisher for Mario's Speech Portfolio.
 * Usage:
 *   node tools/sync-videos.mjs            -> compress new/updated videos in videos-inbox/ and update speeches-data.js
 *   node tools/sync-videos.mjs --publish  -> compress, update, git commit & push to origin main
 *   node tools/sync-videos.mjs --force    -> re-compress even if already in manifest
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const INBOX_DIR = path.join(ROOT, 'videos-inbox');
const OUTPUT_DIR = path.join(ROOT, 'assets', 'speeches');
const MANIFEST_PATH = path.join(OUTPUT_DIR, 'manifest.json');
const DATA_PATH = path.join(ROOT, 'speeches-data.js');
const INDEX_PATH = path.join(ROOT, 'index.html');

const args = new Set(process.argv.slice(2));
const PUBLISH = args.has('--publish');
const FORCE = args.has('--force');

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.3gp', '.avi']);
const MAX_TARGET_BYTES = 30 * 1024 * 1024; // 30 MB per video safety cap for GitHub/Vercel

const SPEECHES = [
    {
        index: 1,
        slug: 'biography',
        code: '01',
        title: 'Biography Speech',
        planet: 'Tatooine',
        sectorCode: 'ORBITAL SECTOR 02 // ARKANIS SECTOR',
        orbitTitle: 'Twin suns horizon',
        orbitMeta: 'TATOOINE · DUNE SEA',
        keywords: ['biograph', 'biograf', 'bio']
    },
    {
        index: 2,
        slug: 'informative',
        code: '02',
        title: 'Informative Speech',
        planet: 'Coruscant',
        sectorCode: 'ORBITAL SECTOR 03 // CORE WORLDS',
        orbitTitle: 'The galaxy at lightspeed',
        orbitMeta: 'CORUSCANT · MERIDIAN STATION',
        keywords: ['informativ', 'inform']
    },
    {
        index: 3,
        slug: 'entertaining',
        code: '03',
        title: 'Entertaining Speech',
        planet: 'Naboo',
        sectorCode: 'ORBITAL SECTOR 04 // CHOMMELL SECTOR',
        orbitTitle: 'Lake country orbit',
        orbitMeta: 'NABOO · MILLENNIUM FALCON',
        keywords: ['entertain', 'entreten', 'humor', 'comedy']
    },
    {
        index: 4,
        slug: 'demonstrative',
        code: '04',
        title: 'Demonstrative Speech',
        planet: 'Dagobah',
        sectorCode: 'ORBITAL SECTOR 05 // SLUIS SECTOR',
        orbitTitle: 'A world beneath the mist',
        orbitMeta: 'DAGOBAH · OUTER RIM',
        keywords: ['demonstrat', 'demostrat', 'demo', 'howto']
    },
    {
        index: 5,
        slug: 'persuasive',
        code: '05',
        title: 'Persuasive Speech',
        planet: 'Mustafar',
        sectorCode: 'ORBITAL SECTOR 06 // ATRACTI SECTOR',
        orbitTitle: 'Where the light meets the dark',
        orbitMeta: 'MUSTAFAR · VOLCANIC WORLD',
        keywords: ['persuasiv', 'persuad']
    },
    {
        index: 6,
        slug: 'special-occasion',
        code: '06',
        title: 'Special Occasion Speech',
        planet: 'Scarif',
        sectorCode: 'ORBITAL SECTOR 07 // ABRION SECTOR',
        orbitTitle: 'Beyond the shield gate',
        orbitMeta: 'SCARIF · TROPICAL ARCHIPELAGO',
        keywords: ['special', 'occasion', 'ocasion', 'ocasión', 'toast', 'brindis']
    },
    {
        index: 7,
        slug: 'motivational',
        code: '07',
        title: 'Motivational Speech',
        planet: 'Yavin IV',
        sectorCode: 'ORBITAL SECTOR 08 // GORDIAN REACH',
        orbitTitle: 'Rising above the canopy',
        orbitMeta: 'YAVIN IV · REBEL MOON',
        keywords: ['motivation', 'motivacion', 'motivación', 'motivat']
    },
    {
        index: 8,
        slug: 'impromptu',
        code: '08',
        title: 'Impromptu Speech',
        planet: 'Utapau',
        sectorCode: 'ORBITAL SECTOR 09 // TARABBA SECTOR',
        orbitTitle: 'In the shadow of the fleet',
        orbitMeta: 'UTAPAU · IMPERIAL STAR DESTROYER',
        keywords: ['impromptu', 'improv', 'improve', 'improvis']
    },
    {
        index: 9,
        slug: 'funeral',
        code: '09',
        title: 'Funeral Speech',
        planet: 'Exegol',
        sectorCode: 'ORBITAL SECTOR 10 // UNKNOWN REGIONS',
        orbitTitle: 'Stillness beyond the veil',
        orbitMeta: 'EXEGOL · DEEP TWILIGHT',
        keywords: ['funeral', 'eulogy', 'tribute']
    },
    {
        index: 10,
        slug: 'farewell',
        code: '10',
        title: 'Farewell Speech',
        planet: 'Ahch-To',
        sectorCode: 'ORBITAL SECTOR 11 // UNKNOWN REGIONS',
        orbitTitle: 'The distant horizon',
        orbitMeta: 'AHCH-TO · FIRST TEMPLE OCEAN',
        keywords: ['farewell', 'despedida', 'goodbye']
    }
];

function resolveFfmpeg() {
    const candidates = [
        path.join(ROOT, 'tools', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
        path.join(ROOT, 'tools', 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
        path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'mario-speech-tools', 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
    ];

    for (const p of candidates) {
        if (fs.existsSync(p)) return p;
    }

    const pathCheck = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8' });
    if (pathCheck.status === 0 && pathCheck.stdout.trim()) {
        return pathCheck.stdout.trim().split(/\r?\n/)[0];
    }

    // Auto-bootstrap ffmpeg-static into LocalAppData (avoids Google Drive node_modules locks)
    const localTools = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'mario-speech-tools');
    fs.mkdirSync(localTools, { recursive: true });
    fs.copyFileSync(path.join(__dirname, 'package.json'), path.join(localTools, 'package.json'));
    console.log('Installing ffmpeg-static locally (one-time setup)...');
    const res = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], {
        cwd: localTools,
        stdio: 'inherit',
        shell: process.platform === 'win32'
    });
    if (res.status !== 0) {
        throw new Error('Could not install ffmpeg-static.');
    }
    const bootstrapped = path.join(localTools, 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    if (!fs.existsSync(bootstrapped)) {
        throw new Error('ffmpeg binary not found after installation.');
    }
    return bootstrapped;
}

function matchSpeech(fileName) {
    const base = path.basename(fileName, path.extname(fileName)).toLowerCase();
    // 1. Match leading number 01..10 or 1..10
    const numMatch = base.match(/^0?([1-9]|10)(?:$|[\s._-])/);
    if (numMatch) {
        const idx = Number(numMatch[1]);
        const byNum = SPEECHES.find(s => s.index === idx);
        if (byNum) return byNum;
    }
    // 2. Match keyword
    for (const sp of SPEECHES) {
        if (sp.keywords.some(k => base.includes(k))) return sp;
    }
    return null;
}

function probeMedia(ffmpegBin, filePath) {
    // ffmpeg -i <file> exits 1 because no output is given, printing stream info to stderr
    const res = spawnSync(ffmpegBin, ['-hide_banner', '-i', filePath], { encoding: 'utf8' });
    const text = `${res.stderr || ''}\n${res.stdout || ''}`;
    let durationSec = 0;
    const durMatch = text.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
    if (durMatch) {
        durationSec = Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
    }
    let width = 0;
    let height = 0;
    const dimMatch = text.match(/Video:.*?,\s*(\d{2,5})x(\d{2,5})(?:[\s,\[]|$)/m);
    if (dimMatch) {
        width = Number(dimMatch[1]);
        height = Number(dimMatch[2]);
    }
    return { durationSec, width, height };
}

function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '';
    const total = Math.round(seconds);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function runFfmpeg(ffmpegBin, ffmpegArgs) {
    const res = spawnSync(ffmpegBin, ffmpegArgs, { stdio: 'inherit' });
    if (res.status !== 0) {
        throw new Error(`ffmpeg exited with code ${res.status}`);
    }
}

function compressVideo(ffmpegBin, inputPath, outputMp4, outputPoster) {
    const tmpMp4 = outputMp4 + '.tmp.mp4';
    const encode = (maxEdge, crf) => {
        const vf = `scale='min(${maxEdge},iw)':'min(${maxEdge},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`;
        runFfmpeg(ffmpegBin, [
            '-y',
            '-i', inputPath,
            '-vf', vf,
            '-c:v', 'libx264',
            '-crf', String(crf),
            '-preset', 'medium',
            '-pix_fmt', 'yuv420p',
            '-c:a', 'aac',
            '-b:a', '96k',
            '-ac', '2',
            '-movflags', '+faststart',
            tmpMp4
        ]);
    };

    encode(1280, 27);
    if (fs.statSync(tmpMp4).size > MAX_TARGET_BYTES) {
        console.log('  > Output exceeded 30 MB, applying tighter compression (960px, CRF 30)...');
        encode(960, 30);
    }

    fs.renameSync(tmpMp4, outputMp4);

    // Probe AFTER transcoding so phone rotation metadata is already baked into width/height
    const info = probeMedia(ffmpegBin, outputMp4);
    const seekTime = info.durationSec > 2.2 ? '1.5' : '0.2';

    runFfmpeg(ffmpegBin, [
        '-y',
        '-ss', seekTime,
        '-i', outputMp4,
        '-frames:v', '1',
        '-update', '1',
        '-vf', `scale='min(720,iw)':'min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
        '-q:v', '4',
        outputPoster
    ]);

    return info;
}

function loadManifest() {
    if (!fs.existsSync(MANIFEST_PATH)) return {};
    try {
        return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    } catch {
        return {};
    }
}

function writeManifest(manifest) {
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function updateSpeechesData(manifest) {
    const rows = SPEECHES.map(sp => {
        const mp4Path = path.join(OUTPUT_DIR, `${sp.slug}.mp4`);
        const posterPath = path.join(OUTPUT_DIR, `${sp.slug}-poster.jpg`);
        let video = null;

        if (fs.existsSync(mp4Path)) {
            const meta = manifest[sp.slug] || {};
            const sizeMb = Number((fs.statSync(mp4Path).size / (1024 * 1024)).toFixed(2));
            const width = meta.width || 720;
            const height = meta.height || 1280;
            video = {
                src: `assets/speeches/${sp.slug}.mp4`,
                poster: fs.existsSync(posterPath) ? `assets/speeches/${sp.slug}-poster.jpg` : null,
                duration: meta.duration || '',
                aspect: height > width ? 'portrait' : 'landscape',
                width,
                height,
                sizeMb
            };
        }

        return {
            index: sp.index,
            slug: sp.slug,
            code: sp.code,
            title: sp.title,
            planet: sp.planet,
            sectorCode: sp.sectorCode,
            orbitTitle: sp.orbitTitle,
            orbitMeta: sp.orbitMeta,
            video
        };
    });

    const content = `/* Speech catalog & video slot registry. Automatically updated by tools/sync-videos.mjs. */\nwindow.SPEECH_PORTFOLIO_DATA = ${JSON.stringify(rows, null, 4)};\n`;
    fs.writeFileSync(DATA_PATH, content, 'utf8');

    // Bump speeches-data.js cache-busting query in index.html
    if (fs.existsSync(INDEX_PATH)) {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
        let html = fs.readFileSync(INDEX_PATH, 'utf8');
        const nextHtml = html.replace(/speeches-data\.js(?:\?v=[^"']*)?/g, `speeches-data.js?v=${stamp}`);
        if (nextHtml !== html) {
            fs.writeFileSync(INDEX_PATH, nextHtml, 'utf8');
        }
    }
}

function publishChanges() {
    console.log('\n--- Publishing to GitHub & Vercel ---');
    execFileSync('git', ['add', 'assets/speeches', 'speeches-data.js', 'index.html'], { cwd: ROOT, stdio: 'inherit' });
    const status = execFileSync('git', ['status', '--porcelain', '--', 'assets/speeches', 'speeches-data.js', 'index.html'], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (!status) {
        console.log('No new changes to commit.');
        return;
    }
    execFileSync('git', ['commit', '-m', 'Update compressed speech videos'], { cwd: ROOT, stdio: 'inherit' });
    execFileSync('git', ['push', 'origin', 'main'], { cwd: ROOT, stdio: 'inherit' });
    console.log('Pushed to GitHub (origin/main). Vercel will deploy automatically.');
}

function main() {
    fs.mkdirSync(INBOX_DIR, { recursive: true });
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });

    const manifest = loadManifest();
    const inboxFiles = fs.readdirSync(INBOX_DIR)
        .filter(f => VIDEO_EXTS.has(path.extname(f).toLowerCase()))
        .sort();

    if (inboxFiles.length === 0) {
        console.log('No video files found in videos-inbox/.');
        updateSpeechesData(manifest);
        return;
    }

    let ffmpegBin = null;
    let processedCount = 0;

    for (const fileName of inboxFiles) {
        const speech = matchSpeech(fileName);
        if (!speech) {
            console.warn(`[SKIP] Could not match "${fileName}" to speeches 01..10. Rename it like "01-biography.mp4".`);
            continue;
        }

        const inputPath = path.join(INBOX_DIR, fileName);
        const stat = fs.statSync(inputPath);
        const outputMp4 = path.join(OUTPUT_DIR, `${speech.slug}.mp4`);
        const outputPoster = path.join(OUTPUT_DIR, `${speech.slug}-poster.jpg`);
        const prev = manifest[speech.slug];

        if (
            !FORCE &&
            prev &&
            prev.sourceName === fileName &&
            prev.sourceSize === stat.size &&
            prev.sourceMtimeMs === stat.mtimeMs &&
            fs.existsSync(outputMp4)
        ) {
            console.log(`[OK] ${speech.code} ${speech.title} (${fileName}) already compressed.`);
            continue;
        }

        if (!ffmpegBin) ffmpegBin = resolveFfmpeg();
        console.log(`\n[COMPRESSING] ${speech.code} ${speech.title} <- ${fileName} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)...`);

        const info = compressVideo(ffmpegBin, inputPath, outputMp4, outputPoster);
        const outSize = fs.statSync(outputMp4).size;
        const pct = stat.size > 0 ? Math.round((1 - outSize / stat.size) * 100) : 0;

        manifest[speech.slug] = {
            sourceName: fileName,
            sourceSize: stat.size,
            sourceMtimeMs: stat.mtimeMs,
            compressedBytes: outSize,
            duration: formatDuration(info.durationSec),
            width: info.width,
            height: info.height,
            aspect: info.height > info.width ? 'portrait' : 'landscape'
        };

        console.log(`[DONE] ${speech.slug}.mp4 -> ${(outSize / (1024 * 1024)).toFixed(2)} MB (${pct}% smaller, ${manifest[speech.slug].aspect}, ${manifest[speech.slug].duration || 'n/a'})`);
        processedCount++;
    }

    writeManifest(manifest);
    updateSpeechesData(manifest);
    console.log(`\nUpdated speeches-data.js (${processedCount} video(s) newly compressed).`);

    if (PUBLISH) {
        publishChanges();
    }
}

main();
