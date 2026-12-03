/* Local, dependency-free space renderer. Expensive surface work is cached; animation uses elapsed time. */
class GalacticScene {
    constructor(canvas, getState) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: false });
        this.getState = getState;
        this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.pointer = { x: 0, y: 0, active: false, type: 'mouse', touchedAt: -10 };
        this.touchCanvas = null;
        this.touchCtx = null;
        this.camera = { x: 0, y: 0 };
        this.surfaces = new Map();
        this.orbitModels = new Map();
        this.time = 0;
        this.warp = 0;
        this.arrival = 1;
        this.previousSector = 'home';
        this.lastTime = 0;
        this.frame = null;
        this.patternsEnabled = true;
        try { this.patternsEnabled = localStorage.getItem('mario-speech-constellations') !== 'off'; } catch (_) {}
        const skyButton = document.getElementById('skyPatternToggle');
        const syncSky = () => {
            skyButton.setAttribute('aria-pressed', String(this.patternsEnabled));
            skyButton.textContent = `Constellations: ${this.patternsEnabled ? 'on' : 'off'}`;
        };
        skyButton.addEventListener('click', () => {
            this.patternsEnabled = !this.patternsEnabled; syncSky();
            try { localStorage.setItem('mario-speech-constellations', this.patternsEnabled ? 'on' : 'off'); } catch (_) {}
        });
        syncSky();
        this.resize = this.resize.bind(this);
        this.animate = this.animate.bind(this);
        this.coarse = window.matchMedia('(pointer: coarse)').matches;
        this.surfaceJobs = [];
        this.surfaceReadyAt = new Map();
        this.observeMix = 0;
        this.extraMeteor = null;
        // Rebuilding the sky is expensive. Debounce it and skip changes that do not
        // alter the canvas (hidden scrollbar in immersive modes, mobile URL bar).
        let resizeTimer = null;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                const w = this.canvas.clientWidth || window.innerWidth;
                const h = this.canvas.clientHeight || window.innerHeight;
                const dw = Math.abs(w - this.width), dh = Math.abs(h - this.height);
                if (dw < 2 && dh < 2) return;
                if (this.coarse && dw < 2 && dh < 170) return;
                this.resize();
            }, 160);
        }, { passive: true });
        window.addEventListener('pointermove', e => this.move(e), { passive: true });
        window.addEventListener('pointerdown', e => this.move(e), { passive: true });
        window.addEventListener('pointerout', e => {
            if (!e.relatedTarget) this.pointer.active = false;
        }, { passive: true });
        const release = () => {
            this.pointer.active = false;
            if (this.pointer.type === 'touch') this.pointer.touchedAt = this.time;
        };
        window.addEventListener('pointerup', e => {
            if (e.pointerType !== 'mouse') release();
        }, { passive: true });
        window.addEventListener('pointercancel', release, { passive: true });
        // Native scrolling cancels Pointer Events. Passive Touch Events continue
        // following the finger, including browsers and hybrid devices with a fine pointer.
        const followTouch = e => {
            const touch = e.touches[0];
            if (touch) this.move({ clientX: touch.clientX, clientY: touch.clientY, pointerType: 'touch' });
        };
        window.addEventListener('touchstart', followTouch, { passive: true });
        window.addEventListener('touchmove', followTouch, { passive: true });
        window.addEventListener('touchend', e => { if (!e.touches.length) release(); }, { passive: true });
        window.addEventListener('touchcancel', release, { passive: true });
        window.addEventListener('blur', () => { this.pointer.active = false; });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                cancelAnimationFrame(this.frame);
                this.frame = null;
            } else if (this.frame === null) {
                this.lastTime = 0;
                this.frame = requestAnimationFrame(this.animate);
            }
        });
        this.resize();
    }

    // Seeded noise keeps planets and dust stable between frames and screen rotations.
    hash(x, y, z = 0) {
        const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
        return n - Math.floor(n);
    }

    noise(x, y, z) {
        const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
        const smooth = n => n * n * (3 - 2 * n);
        const fx = smooth(x - ix), fy = smooth(y - iy), fz = smooth(z - iz);
        const mix = (a, b, t) => a + (b - a) * t;
        const plane = dz => mix(
            mix(this.hash(ix, iy, iz + dz), this.hash(ix + 1, iy, iz + dz), fx),
            mix(this.hash(ix, iy + 1, iz + dz), this.hash(ix + 1, iy + 1, iz + dz), fx), fy);
        return mix(plane(0), plane(1), fz);
    }

    terrain(x, y, z) {
        return this.noise(x, y, z) * 0.57 + this.noise(x * 2.1, y * 2.1, z * 2.1) * 0.27
            + this.noise(x * 4.3, y * 4.3, z * 4.3) * 0.11 + this.noise(x * 9, y * 9, z * 9) * 0.05;
    }

    resize() {
        this.width = this.canvas.clientWidth || window.innerWidth;
        this.height = this.canvas.clientHeight || window.innerHeight;
        // Match the rendered dimensions and Retina screens, with a bounded pixel budget.
        // Two device pixels per CSS pixel is visually indistinguishable here and
        // halves the fill cost on 3x phones.
        const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6000000 / (this.width * this.height)));
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.dpr = dpr;
        if (this.touchCanvas) this.resizeTouchCanvas();
        const count = Math.min(1800, Math.max(750, Math.round(this.width * this.height / 850)));
        this.stars = Array.from({ length: count }, (_, i) => ({
            x: this.hash(i, 1), y: this.hash(i, 2), depth: 0.15 + this.hash(i, 3) * 0.85,
            radius: 0.25 + Math.pow(this.hash(i, 4), 5) * 1.35,
            alpha: 0.2 + this.hash(i, 5) * 0.8,
            phase: this.hash(i, 6) * Math.PI * 2,
            color: ['#dce8ff', '#fff5de', '#afcfff', '#ffffff'][i % 4]
        }));
        this.warpStars = Array.from({ length: this.width < 768 ? 650 : 900 }, (_, i) => ({
            angle: this.hash(i, 8) * Math.PI * 2,
            z: this.hash(i, 9), radius: 0.2 + this.hash(i, 10) * 0.8
        }));
        this.makeConstellationMap();
        this.makeNebula();
        this.makeStarLayer();
    }

    // Faint stars never twinkle visibly, so they are baked once. Only the brighter
    // ~15% are drawn per frame.
    makeStarLayer() {
        const layer = document.createElement('canvas');
        layer.width = this.canvas.width; layer.height = this.canvas.height;
        const c = layer.getContext('2d');
        c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.brightStars = [];
        for (const st of this.stars) {
            if (st.radius > .9) { this.brightStars.push(st); continue; }
            c.globalAlpha = st.alpha * .88;
            c.fillStyle = st.color;
            c.beginPath(); c.arc(st.x * this.width, st.y * this.height, st.radius, 0, Math.PI * 2); c.fill();
        }
        this.starLayer = layer;
    }

    move(e) {
        this.pointer.x = e.clientX / this.width * 2 - 1;
        this.pointer.y = e.clientY / this.height * 2 - 1;
        this.pointer.active = true;
        this.pointer.type = e.pointerType || 'mouse';
        this.pointer.touchedAt = this.time;
        if (this.pointer.type === 'touch' && !this.touchCanvas) {
            this.touchCanvas = document.createElement('canvas');
            this.touchCanvas.className = 'constellation-touch-layer';
            this.touchCanvas.setAttribute('aria-hidden', 'true');
            this.touchCtx = this.touchCanvas.getContext('2d');
            document.body.appendChild(this.touchCanvas);
            this.resizeTouchCanvas();
        }
    }

    resizeTouchCanvas() {
        this.touchCanvas.width = this.canvas.width;
        this.touchCanvas.height = this.canvas.height;
        this.touchCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    touchStrength() {
        if (this.pointer.type !== 'touch') return 0;
        return this.pointer.active ? 1 : Math.max(0, 1 - (this.time - this.pointer.touchedAt) / 2.8);
    }

    drawTouchConnections() {
        if (!this.touchCtx) return;
        const c = this.touchCtx, w = this.width, h = this.height;
        const strength = this.touchStrength();
        if (!this.patternsEnabled || strength <= 0) {
            if (this.touchVisible) c.clearRect(0,0,w,h);
            this.touchVisible = false;
            return;
        }
        c.clearRect(0,0,w,h);
        this.touchVisible = true;
        const x = (this.pointer.x+1)*w/2, y = (this.pointer.y+1)*h/2;
        const reach = w < 768 ? 230 : 260;
        c.lineCap = 'round';
        // Reuse the sky's fixed stars. Only nearby connections appear over opaque
        // reading cards, then fade; the layer never receives pointer/touch input.
        for (const link of this.starLinks) {
            const ax=link.a.x*w, ay=link.a.y*h, bx=link.b.x*w, by=link.b.y*h;
            const proximity=Math.max(0,1-Math.hypot((ax+bx)/2-x,(ay+by)/2-y)/reach);
            const light=proximity*strength;
            if (light < .06) continue;
            const progress=this.motion.matches?1:Math.min(1,link.light/.24);
            c.strokeStyle=`rgba(167,218,248,${light*.52})`; c.lineWidth=1.1;
            c.beginPath(); c.moveTo(ax,ay); c.lineTo(ax+(bx-ax)*progress,ay+(by-ay)*progress); c.stroke();
            for (const [sx,sy] of [[ax,ay],[bx,by]]) {
                c.fillStyle=`rgba(118,198,255,${light*.1})`;
                c.beginPath(); c.arc(sx,sy,5,0,Math.PI*2); c.fill();
                c.fillStyle=`rgba(224,244,255,${light*.74})`;
                c.beginPath(); c.arc(sx,sy,1.5,0,Math.PI*2); c.fill();
            }
        }
    }

    makeNebula() {
        const layer = document.createElement('canvas');
        layer.width = Math.min(1600, Math.round(this.width * 1.25));
        layer.height = Math.min(1200, Math.round(this.height * 1.25));
        const c = layer.getContext('2d');
        const w = layer.width, h = layer.height;
        // Overlapping, uneven dust clouds, not a uniform diagonal glow.
        for (let i = 0; i < 95; i++) {
            const t = this.hash(i, 13);
            const x = t * w;
            const y = h * (0.9 - t * 0.85) + (this.hash(i, 14) - 0.5) * h * 0.4;
            const r = Math.min(w, h) * (0.12 + this.hash(i, 15) * 0.24);
            const g = c.createRadialGradient(x, y, 0, x, y, r);
            const tint = i % 3 === 0 ? '119,91,146' : i % 3 === 1 ? '55,102,148' : '141,153,179';
            g.addColorStop(0, `rgba(${tint},0.055)`);
            g.addColorStop(0.4, `rgba(${tint},0.022)`);
            g.addColorStop(1, `rgba(${tint},0)`);
            c.fillStyle = g;
            c.fillRect(x - r, y - r, r * 2, r * 2);
        }
        for (let i = 0; i < 9000; i++) {
            const x = this.hash(i, 21) * w;
            const spread = (this.hash(i, 22) + this.hash(i, 23) - 1) * h * 0.33;
            const y = h * (0.9 - x / w * 0.85) + spread;
            c.fillStyle = `rgba(211,220,239,${0.08 + this.hash(i, 24) * 0.4})`;
            const r = this.hash(i, 25) < 0.97 ? 0.65 : 1.1;
            c.fillRect(x, y, r, r);
        }
        // Dust lanes obscure some of the stars in the galactic plane.
        for (let i = 0; i < 35; i++) {
            const t = i / 35;
            const x = w * t, y = h * (0.85 - t * 0.85) + Math.sin(t * 14) * h * 0.04;
            const r = h * (0.035 + this.hash(i, 28) * 0.07);
            const g = c.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, 'rgba(0,2,8,0.5)'); g.addColorStop(1, 'rgba(0,2,8,0)');
            c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
        }
        // A few warmer emission knots and a faint, distant spiral galaxy add depth.
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 14; i++) {
            const t = this.hash(i, 51);
            const x = t * w, y = h * (0.88 - t * 0.82) + (this.hash(i, 52) - .5) * h * .22;
            const r = Math.min(w, h) * (0.03 + this.hash(i, 53) * 0.07);
            const tint = i % 2 ? '196,92,122' : '96,170,196';
            const g = c.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, `rgba(${tint},0.06)`); g.addColorStop(1, `rgba(${tint},0)`);
            c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
        }
        const gx = w * .16, gy = h * .2, gr = Math.min(w, h) * .05;
        c.save(); c.translate(gx, gy); c.rotate(-.5); c.scale(1, .38);
        const core = c.createRadialGradient(0, 0, 0, 0, 0, gr);
        core.addColorStop(0, 'rgba(255,240,215,0.32)'); core.addColorStop(.25, 'rgba(210,200,230,0.1)'); core.addColorStop(1, 'rgba(150,170,220,0)');
        c.fillStyle = core; c.beginPath(); c.arc(0, 0, gr, 0, Math.PI * 2); c.fill();
        for (let i = 0; i < 260; i++) {
            const arm = i % 2 ? Math.PI : 0, s = this.hash(i, 61);
            const a = arm + s * 4.2, rr = gr * (.12 + s * .95);
            c.fillStyle = `rgba(205,215,240,${.12 * (1 - s)})`;
            c.fillRect(Math.cos(a) * rr + (this.hash(i, 62) - .5) * 3, Math.sin(a) * rr + (this.hash(i, 63) - .5) * 3, 1, 1);
        }
        c.restore();
        c.globalCompositeOperation = 'source-over';
        this.nebula = layer;
    }

    // Planet textures are generated a few rows at a time in idle periods, so a
    // section jump never waits for thousands of noise samples on the main thread.
    *surfaceBuilder(sector) {
        const size = this.coarse ? (sector === 'informative' ? 520 : 440) : (sector === 'informative' ? 720 : 600);
        const layer = document.createElement('canvas');
        layer.width = layer.height = size;
        const c = layer.getContext('2d');
        const image = c.createImageData(size, size);
        const lava = sector === 'persuasive';
        const city = sector === 'informative';
        const desert = sector === 'biography' || sector === 'impromptu';
        const swamp = sector === 'demonstrative' || sector === 'motivational';
        const twilight = sector === 'funeral';
        const ocean = sector === 'entertaining' || sector === 'special-occasion' || sector === 'farewell';
        const L = [-0.74, -0.505, 0.446];
        // Each world gets its own continents and cloud patterns.
        const seed = ({
            biography: 11,
            informative: 71,
            entertaining: 37,
            demonstrative: 0,
            persuasive: 23,
            'special-occasion': 53,
            motivational: 83,
            impromptu: 97,
            funeral: 109,
            farewell: 127
        })[sector] || 0;
        for (let py = 0; py < size; py++) {
            for (let px = 0; px < size; px++) {
                const x = (px + 0.5) / size * 2 - 1, y = (py + 0.5) / size * 2 - 1;
                const distance = x * x + y * y;
                if (distance > 1) continue;
                const z = Math.sqrt(1 - distance);
                const n = this.terrain(x * 4.5 + 15 + seed, y * 4.5 + 8, z * 4.5 + 2 + seed * .5);
                const fine = this.noise(x * 75 + 30, y * 75 + 30, z * 75 + 30);
                const ndl = x * L[0] + y * L[1] + z * L[2];
                const light = Math.max(0, ndl);
                // Soft terminator instead of a hard cut between day and night.
                const shade = 0.018 + Math.pow(light, 0.8) * 1.22 + Math.max(0, Math.min(1, (ndl + .12) / .12)) * .03;
                const seaLevel = swamp ? 0.43 : ocean ? 0.56 : 0.53;
                const isWater = !lava && !city && !desert && !twilight && n <= seaLevel;
                let rgb;
                if (lava) rgb = [48 + n * 42, 20 + n * 12, 19 + n * 12];
                else if (city) rgb = [46 + n * 30, 47 + n * 27, 50 + n * 27];
                else if (twilight) rgb = [26 + n * 36 + fine * 10, 32 + n * 42 + fine * 10, 58 + n * 68];
                else if (desert) rgb = [96 + n * 82 + fine * 10, 78 + n * 66 + fine * 8, 58 + n * 46];
                else if (!isWater) {
                    const height = (n - seaLevel) / (1 - seaLevel);
                    rgb = swamp
                        ? [34 + fine * 22 + height * 20, 58 + n * 46, 40 + fine * 20]
                        : [48 + fine * 26 + height * 70, 82 + n * 40 + height * 30, 50 + fine * 22 + height * 40];
                } else {
                    const depth = (seaLevel - n) / seaLevel;
                    rgb = ocean ? [10 + fine * 8, 70 + (1 - depth) * 70, 104 + (1 - depth) * 60] : [10 + fine * 10, 44 + (1 - depth) * 40, 74 + (1 - depth) * 50];
                }
                const cloudNoise = this.terrain(x * 7 + 50 + seed, y * 10 + Math.sin(x * 5) + 20, z * 7 + 12);
                const clouds = !lava && !city ? Math.max(0, Math.min(1, (cloudNoise - (swamp ? 0.47 : 0.52)) * 4.2)) : 0;
                // Clouds cast a faint shadow, sampled slightly toward the light.
                const shadowNoise = !lava && !city ? this.terrain(x * 7 + 50 + seed - L[0] * .05, y * 10 + Math.sin(x * 5) + 20 - L[1] * .05, z * 7 + 12) : 0;
                const cloudShadow = Math.max(0, Math.min(1, (shadowNoise - 0.52) * 4.2)) * (1 - clouds) * .45;
                const ice = !lava && !city && Math.abs(y) > 0.87 ? Math.min(1, (Math.abs(y) - 0.87) * 6) : 0;
                const edge = Math.pow(1 - z, 3) * Math.max(0, light) * 70;
                const spec = isWater ? Math.pow(Math.max(0, 2 * ndl * z - L[2]), 28) * (1 - clouds) * 1.1 : 0;
                const dusk = !lava && !city ? Math.max(0, 1 - Math.abs(ndl - .04) / .1) * .5 : 0;
                let cityEmission = 0;
                if (city) {
                    // An inhabited ecumenopolis: city grids emit across the whole globe.
                    const longitude = Math.atan2(x, z), latitude = Math.asin(y);
                    const avenue = Math.min(Math.abs(Math.sin(longitude * 78)), Math.abs(Math.sin(latitude * 83 + longitude * 9)));
                    const district = this.noise(x * 23 + 4, y * 23 + 7, z * 23 + 9);
                    const windows = fine > .56 && n > .31 ? (fine - .5) * 1.8 : 0;
                    const roads = avenue < .12 ? (.12 - avenue) * 5.5 : 0;
                    cityEmission = (windows + roads) * (.48 + district * .52) * (.5 + (1 - Math.min(light * 1.6, 1)) * .5);
                }
                const offset = (py * size + px) * 4;
                for (let ch = 0; ch < 3; ch++) {
                    let v = (rgb[ch] * (1 - cloudShadow) + clouds * (212 - rgb[ch]) + ice * 110) * shade;
                    v += edge * [0.3, 0.65, 1][ch];
                    v += spec * [255, 240, 215][ch];
                    v += dusk * [70, 30, 10][ch] * (1 - clouds * .5);
                    if (lava) {
                        const crack = Math.abs(n - 0.5);
                        if (crack < 0.018 && fine > 0.4) v += [240, 72, 10][ch] * (0.55 + fine * 0.45) * (1 - crack / .018);
                        v += [90, 18, 0][ch] * Math.max(0, .5 - n) * (1 - light) * .5;
                    }
                    if (city) v += [249, 188, 106][ch] * cityEmission;
                    image.data[offset + ch] = Math.min(255, v);
                }
                image.data[offset + 3] = Math.min(255, (1 - Math.sqrt(distance)) * size * 255);
            }
            if (py % 3 === 2) yield;
        }
        c.putImageData(image, 0, 0);
        this.surfaces.set(sector, layer);
        this.surfaceReadyAt.set(sector, this.time);
    }

    queueSurface(sector, priority = false) {
        if (sector === 'home' || this.surfaces.has(sector)) return;
        let job = this.surfaceJobs.find(j => j.sector === sector);
        if (!job) { job = { sector, gen: this.surfaceBuilder(sector) }; this.surfaceJobs.push(job); }
        if (priority) { this.surfaceJobs.splice(this.surfaceJobs.indexOf(job), 1); this.surfaceJobs.unshift(job); }
        if (!this.surfaceRunning) this.runSurfaceJobs();
    }

    runSurfaceJobs() {
        this.surfaceRunning = true;
        const idle = window.requestIdleCallback || (cb => setTimeout(() => cb({ timeRemaining: () => 8 }), 24));
        idle(deadline => {
            const until = performance.now() + Math.max(4, Math.min(10, deadline.timeRemaining()));
            while (this.surfaceJobs.length && performance.now() < until) {
                const job = this.surfaceJobs[0];
                if (job.gen.next().done) this.surfaceJobs.shift();
            }
            if (this.surfaceJobs.length) this.runSurfaceJobs();
            else this.surfaceRunning = false;
        }, { timeout: 120 });
    }

    // Compatibility for callers that want a texture prepared ahead of time.
    planetSurface(sector) { this.queueSurface(sector, true); return this.surfaces.get(sector) || null; }

    sphere(x, y, r, sector, atmosphere = true) {
        const c = this.ctx;
        const tints = {
            biography: '214,170,110',
            informative: '232,186,110',
            entertaining: '90,160,220',
            demonstrative: '74,178,140',
            persuasive: '214,72,24',
            'special-occasion': '70,196,192',
            motivational: '96,184,132',
            impromptu: '200,162,118',
            funeral: '108,136,204',
            farewell: '112,172,226'
        };
        const tint = tints[sector] || '90,160,220';
        if (atmosphere) {
            const glow = c.createRadialGradient(x, y, r * 0.96, x, y, r * 1.18);
            glow.addColorStop(0, `rgba(${tint},0.3)`);
            glow.addColorStop(0.3, `rgba(${tint},0.09)`);
            glow.addColorStop(1, `rgba(${tint},0)`);
            c.fillStyle = glow; c.beginPath(); c.arc(x, y, r * 1.18, 0, Math.PI * 2); c.fill();
        }
        const surface = this.surfaces.get(sector);
        const readyFor = surface ? this.time - (this.surfaceReadyAt.get(sector) ?? -10) : 0;
        if (!surface || readyFor < .7) {
            // Quick stand-in while the detailed surface finishes, then a short crossfade.
            if (!surface) this.queueSurface(sector, true);
            const g = c.createRadialGradient(x - r * .45, y - r * .35, r * .05, x, y, r);
            g.addColorStop(0, `rgba(${tint},0.55)`); g.addColorStop(.6, `rgba(${tint},0.16)`); g.addColorStop(1, 'rgba(2,5,13,0.95)');
            c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        }
        if (surface) {
            c.globalAlpha = Math.min(1, readyFor / .7);
            c.drawImage(surface, x - r, y - r, r * 2, r * 2);
            c.globalAlpha = 1;
        }
        // A thin, bright atmospheric rim on the lit side sells the scale.
        // Clipped to the lit (upper-left) half so the night side stays dark.
        const rim = c.createRadialGradient(x, y, r * .9, x, y, r * 1.015);
        rim.addColorStop(0, `rgba(${tint},0)`); rim.addColorStop(1, `rgba(${tint},0.38)`);
        c.save(); c.beginPath(); c.arc(x, y, r * 1.02, Math.PI * .62, Math.PI * 1.9); c.closePath(); c.clip();
        c.fillStyle = rim; c.beginPath(); c.arc(x, y, r * 1.015, 0, Math.PI * 2); c.fill();
        c.restore();
    }

    // Bake detailed models once. Camera movement and zoom only composite the finished artwork.
    orbitalModel(key, width, height, paint) {
        if (this.orbitModels.has(key)) return this.orbitModels.get(key);
        const image = document.createElement('canvas');
        image.width = width * 2;
        image.height = height * 2;
        const sceneContext = this.ctx;
        this.ctx = image.getContext('2d');
        this.ctx.setTransform(2, 0, 0, 2, width, height);
        try { paint(); } finally { this.ctx = sceneContext; }
        this.orbitModels.set(key, image);
        return image;
    }

    deathStar(x, y, r) {
        const image = this.orbitalModel('death-star', 550, 550, () => this.paintDeathStar(270));
        const extent = r * 550 / 270;
        this.ctx.drawImage(image, x - extent / 2, y - extent / 2, extent, extent);
    }

    paintDeathStar(r) {
        const c = this.ctx;
        const size = Math.round(r * 4);
        const body = c.createImageData(size, size);
        // Map rectangular armor districts onto a sphere, then light their relief.
        for (let py = 0; py < size; py++) {
            const y = (py + .5) / (size / 2) - 1;
            const latitude = Math.asin(y);
            const row = (latitude + 1.58) * 42;
            const tier = Math.floor(row);
            const rowEdge = row - tier;
            for (let px = 0; px < size; px++) {
                const x = (px + .5) / (size / 2) - 1;
                const radius = x * x + y * y;
                if (radius >= 1) continue;
                const z = Math.sqrt(1 - radius);
                const col = Math.atan2(x, z) * (38 + tier % 4 * 3) + (tier % 2) * .5;
                const block = Math.floor(col);
                const edge = col - block;
                const material = this.hash(block, tier, 91);
                const plating = this.hash(Math.floor(col * 6), Math.floor(row * 4), 19);
                const grain = this.hash(px, py, 31);
                const sun = Math.max(0, -.62 * x - .49 * y + .61 * z);
                const seam = rowEdge < .055 || edge < .028 ? -34 : rowEdge < .10 ? 17 : 0;
                const inset = plating < .17 && rowEdge > .27 && rowEdge < .76 ? -16 : 0;
                const equator = y - (.13 * z - .035 * x);
                const trench = Math.abs(equator) < .018;
                const window = grain > .976 && plating > .68 ? (trench ? 112 : 58) : 0;
                let lit = (112 + material * 52 + plating * 13 + grain * 12 + seam + inset) * (.13 + sun * .93);
                if (trench) lit *= .29;
                if (Math.abs(equator - .022) < .004) lit += sun * 24;
                const i = (py * size + px) * 4;
                body.data[i] = lit * .94 + window;
                body.data[i + 1] = lit + window * .9;
                body.data[i + 2] = lit * 1.08 + window * .66 + 5;
                body.data[i + 3] = Math.min(255, (1 - radius) * size * 128);
            }
        }
        c.putImageData(body, (c.canvas.width - size) / 2, (c.canvas.height - size) / 2);

        c.save();
        c.translate(-r * .34, -r * .34);
        c.rotate(-.38);
        c.scale(.86, 1);
        const dish = r * .241;
        const ring = c.createLinearGradient(-dish, -dish, dish, dish);
        ring.addColorStop(0, '#242e35'); ring.addColorStop(.43, '#74818c'); ring.addColorStop(1, '#bac1c6');
        c.fillStyle = ring; c.beginPath(); c.arc(0, 0, dish * 1.06, 0, Math.PI * 2); c.fill();
        const bowl = c.createRadialGradient(dish * .5, dish * .42, 0, -dish * .22, -dish * .23, dish * 1.35);
        bowl.addColorStop(0, '#798995'); bowl.addColorStop(.38, '#5d6e79'); bowl.addColorStop(.7, '#303f49'); bowl.addColorStop(1, '#111a23');
        c.fillStyle = bowl; c.beginPath(); c.arc(0, 0, dish, 0, Math.PI * 2); c.fill();
        c.save(); c.clip();
        for (let i = 0; i < 26; i++) {
            const angle = i / 26 * Math.PI * 2;
            c.save(); c.rotate(angle);
            c.strokeStyle = 'rgba(9,17,25,.43)'; c.lineWidth = .55;
            c.beginPath(); c.moveTo(dish * .12, 0); c.quadraticCurveTo(dish * .62, dish * .04, dish, 0); c.stroke();
            if (i % 3 === 0) {
                c.fillStyle = '#b7c5cc'; c.fillRect(dish * .8, -1, dish * .028, 2);
                c.fillStyle = '#1d292e'; c.fillRect(dish * .66, -1, dish * .08, 2);
            }
            c.restore();
        }
        for (const fraction of [.17, .32, .56, .77, .94]) {
            c.beginPath(); c.ellipse(dish * .035, dish * .035, dish * fraction, dish * fraction * .94, 0, 0, Math.PI * 2);
            c.strokeStyle = 'rgba(12,22,30,.58)'; c.lineWidth = 1; c.stroke();
        }
        c.restore();
        this.glow(dish * .04, dish * .04, dish * .16, '141,208,167', .41);
        c.fillStyle = '#a4b6ac'; c.beginPath(); c.arc(dish * .04, dish * .04, dish * .033, 0, Math.PI * 2); c.fill();
        c.restore();
    }

    superlaser(x, y, r) {
        const c = this.ctx;
        const tx = Math.max(18, Math.min(this.width * .49, x - r - 24));
        const ty = y * 0.61;
        const targetR = this.width < 768 ? 8 : 13;
        const phase = (this.time + 18) % 34;
        const impact = !this.motion.matches && phase > 26.1 && phase < 27.7;
        if (!impact) {
            const moon = c.createRadialGradient(tx-targetR*0.4,ty-targetR*0.4,0,tx,ty,targetR);
            moon.addColorStop(0,'#959ea7'); moon.addColorStop(0.5,'#4a5661'); moon.addColorStop(1,'#080f1b');
            c.fillStyle=moon; c.beginPath(); c.arc(tx,ty,targetR,0,Math.PI*2); c.fill();
            c.fillStyle='#16232c';
            c.beginPath(); c.arc(tx-targetR*0.2,ty-targetR*0.1,targetR*0.23,0,Math.PI*2); c.fill();
        }
        if (this.motion.matches || phase < 24.6 || phase > 27.7) return;
        const dx=x-r*0.34,dy=y-r*0.34;
        const vx=tx-dx,vy=ty-dy,dist=Math.hypot(vx,vy);
        const cx=dx+vx/dist*r*0.32,cy=dy+vy/dist*r*0.32;
        const charge=Math.min(1,(phase-24.6)/1.25);
        if(phase<26.15) {
            c.strokeStyle=`rgba(119,232,151,${charge*0.65})`; c.lineWidth=0.7;
            for(let i=0;i<8;i++) {
                const a=i/8*Math.PI*2;
                c.beginPath(); c.moveTo(dx+Math.cos(a)*r*0.17,dy+Math.sin(a)*r*0.17);
                c.lineTo(cx,cy); c.stroke();
            }
            const bloom=c.createRadialGradient(cx,cy,0,cx,cy,12);
            bloom.addColorStop(0,`rgba(201,255,211,${charge*0.8})`); bloom.addColorStop(1,'rgba(69,218,113,0)');
            c.fillStyle=bloom; c.fillRect(cx-12,cy-12,24,24);
        }
        if(phase>25.85 && phase<26.17) {
            c.strokeStyle='#59c981'; c.lineWidth=4; c.globalAlpha=0.65;
            c.beginPath(); c.moveTo(cx,cy); c.lineTo(tx,ty); c.stroke();
            c.strokeStyle='#d4ffdf'; c.lineWidth=1; c.globalAlpha=0.95; c.stroke(); c.globalAlpha=1;
        }
        if(impact) {
            const elapsed=(phase-26.1)/1.6;
            const radius=targetR*(1+elapsed*3.5);
            const blast=c.createRadialGradient(tx,ty,0,tx,ty,radius);
            blast.addColorStop(0,`rgba(226,225,179,${(1-elapsed)*0.9})`);
            blast.addColorStop(0.3,`rgba(143,191,138,${(1-elapsed)*0.45})`);
            blast.addColorStop(1,'rgba(88,149,118,0)');
            c.fillStyle=blast; c.beginPath(); c.arc(tx,ty,radius,0,Math.PI*2); c.fill();
            c.strokeStyle=`rgba(201,223,183,${(1-elapsed)*0.5})`; c.lineWidth=0.6;
            c.beginPath(); c.ellipse(tx,ty,radius*1.5,radius*0.28,-0.2,0,Math.PI*2); c.stroke();
        }
    }

    polygon(points, fill, stroke = null) {
        const c = this.ctx;
        c.beginPath(); points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath();
        c.fillStyle = fill; c.fill();
        if (stroke) { c.strokeStyle = stroke; c.lineWidth = 0.7; c.stroke(); }
    }

    // Layered plates, recessed machinery and pin lights follow each model's surface.
    hullPlates(outline, bounds, tint, seed) {
        const c = this.ctx;
        c.save();
        this.polygon(outline, tint);
        c.clip();
        const [x, y, width, height] = bounds;
        for (let row = 0; row < Math.ceil(height / 4); row++) {
            for (let col = 0; col < Math.ceil(width / 9); col++) {
                const noise = this.hash(col, row, seed);
                const left = x + col * 9 + (row % 2) * 4;
                const top = y + row * 4;
                c.fillStyle = noise > .52 ? 'rgba(226,232,236,.10)' : 'rgba(11,17,22,.19)';
                c.fillRect(left, top, 7 + noise, 2.8);
                c.fillStyle = 'rgba(12,19,23,.37)';
                c.fillRect(left, top + 3.15, 8, .5);
                if (noise > .91) {
                    c.fillStyle = noise > .975 ? '#a5d6ee' : '#d4be98';
                    c.fillRect(left + 1.5, top + .8, 1.3, .6);
                }
            }
        }
        c.restore();
    }

    destroyer(x, y, scale) {
        const image = this.orbitalModel('imperial-destroyer', 384, 235, () => this.paintDestroyer());
        const c = this.ctx;
        c.save(); c.translate(x, y); c.rotate(-.13); c.scale(scale, scale);
        c.drawImage(image, -192, -117.5, 384, 235);
        c.restore();
    }

    paintDestroyer() {
        const c = this.ctx;
        const hull = c.createLinearGradient(-70,-77,60,62);
        hull.addColorStop(0, '#bfc4c3'); hull.addColorStop(.5, '#77838a'); hull.addColorStop(1, '#343f4a');
        const side = c.createLinearGradient(0,12,0,72);
        side.addColorStop(0, '#18222c'); side.addColorStop(.65, '#414e57'); side.addColorStop(1, '#141c25');
        const spine = [-35, 12];
        for (let i = 0; i < 3; i++) {
            const ex = -141 + i * 5, ey = -23 + i * 29;
            this.glow(ex, ey, 14, '82,165,255', .63);
            c.fillStyle = '#3f5f82'; c.beginPath(); c.ellipse(ex, ey, 4.5, 9, -.13, 0, Math.PI * 2); c.fill();
        }
        this.hullPlates([[-150,-46],[169,33],[-120,74],[-142,49]], [-151,-47,323,122], side, 85);
        this.hullPlates([[-150,-58],[169,33],spine,[-142,-3]], [-151,-61,323,98], hull, 92);
        this.hullPlates([[-142,-3],spine,[169,33],[-131,57]], [-145,-3,316,65], '#586670', 95);
        c.strokeStyle = '#b7bdbe'; c.lineWidth = .9;
        c.beginPath(); c.moveTo(-150,-58); c.lineTo(169,33); c.lineTo(-131,57); c.stroke();
        this.hullPlates([[-111,-37],[94,23],[-98,30],[-104,4]], [-115,-38,215,70], '#44545f', 17);
        this.hullPlates([[-105,-43],[86,20],[-97,18],[-104,-7]], [-106,-44,196,67], hull, 47);
        this.hullPlates([[-89,-41],[45,5],[-78,12]], [-90,-43,138,57], '#838f94', 53);
        this.polygon([[-84,-29],[-42,-13],[-33,-55],[-76,-72]], '#65727d');
        this.hullPlates([[-110,-71],[-24,-49],[-18,-63],[-104,-87]], [-111,-89,96,42], hull, 33);
        this.hullPlates([[-110,-71],[-24,-49],[-24,-38],[-107,-59]], [-111,-73,90,40], '#273640', 26);
        for (const [x,y] of [[-93,-86],[-41,-72]]) {
            c.fillStyle = '#68777f'; c.fillRect(x - 1.3, y, 2.6, 11);
            const dome = c.createLinearGradient(x - 4,y - 7,x + 4,y + 3);
            dome.addColorStop(0,'#d4d9d7'); dome.addColorStop(1,'#46525b');
            c.fillStyle = dome; c.beginPath(); c.arc(x,y - 3,5.7,0,Math.PI*2); c.fill();
        }
        c.strokeStyle = '#d4ddde'; c.lineWidth = .65;
        c.beginPath(); c.moveTo(-103,-67); c.lineTo(-31,-48); c.stroke();
    }

    falcon(x, y, scale, angle = -.22) {
        const image = this.orbitalModel('falcon', 160, 120, () => this.paintFalcon());
        const c = this.ctx;
        c.save(); c.translate(x, y); c.rotate(angle); c.scale(scale, scale);
        c.drawImage(image, -80, -60, 160, 120);
        c.restore();
    }

    paintFalcon() {
        const c = this.ctx;
        const disk = Array.from({ length: 50 }, (_, i) => {
            const angle = i / 50 * Math.PI * 2;
            return [-6 + Math.cos(angle) * 42, Math.sin(angle) * 29];
        });
        const metal = c.createLinearGradient(-39,-30,26,35);
        metal.addColorStop(0,'#c7c5b6'); metal.addColorStop(.48,'#929590'); metal.addColorStop(1,'#485359');
        const lowerHull = disk.map(([x,y]) => [x,y + 8]);
        this.hullPlates(lowerHull, [-51,-23,91,64], '#35414a', 23);
        this.glow(-37, 7, 20, '96,185,255', .65);
        c.strokeStyle = '#bdeeff'; c.lineWidth = 2.6;
        c.beginPath(); c.ellipse(-7,7,40,27,0,Math.PI*.71,Math.PI*1.37); c.stroke();
        this.hullPlates(disk, [-49,-32,88,65], metal, 74);
        for (const wing of [-1,1]) {
            const mirrored = points => points.map(([x,y]) => [x,y * wing]);
            this.polygon(mirrored([[16,7],[58,6],[67,16],[12,29],[13,20]]), '#343d40');
            this.hullPlates(mirrored([[12,7],[57,4],[67,13],[14,24],[8,19]]), [6,-29,63,58], metal, 31 + wing);
            this.polygon(mirrored([[35,11],[47,9],[47,13],[35,16]]), '#704440');
        }
        for (let i = 0; i < 12; i++) {
            const angle = i / 12 * Math.PI * 2;
            c.strokeStyle = 'rgba(28,30,31,.69)'; c.lineWidth = .65;
            c.beginPath(); c.moveTo(-6 + Math.cos(angle)*13, Math.sin(angle)*10);
            c.lineTo(-6 + Math.cos(angle)*40, Math.sin(angle)*27); c.stroke();
        }
        for (let i = 0; i < 6; i++) {
            const angle = 2 + i * .44;
            const x = -6 + Math.cos(angle)*26, y = Math.sin(angle)*18;
            c.fillStyle = '#253139'; c.beginPath(); c.ellipse(x,y,4.6,3.3,angle,0,Math.PI*2); c.fill();
            c.strokeStyle = '#a3aaa5'; c.lineWidth = .6; c.stroke();
            c.fillStyle = '#68757a'; c.fillRect(x - 2,y - .35,4,.7);
        }
        c.fillStyle = '#abb0a6'; c.beginPath(); c.ellipse(-6,0,11,8,0,0,Math.PI*2); c.fill();
        c.strokeStyle = '#434a4d'; c.lineWidth = 1.2; c.stroke();
        this.polygon([[-8,-3],[6,-3],[6,1],[-8,2]], '#43505a');
        this.polygon([[8,17],[31,29],[48,26],[48,19],[17,12]], '#9b9d92', '#4d5658');
        this.polygon([[39,19],[50,20],[53,24],[48,27],[38,26]], '#313f4b', '#acb1ae');
        c.fillStyle = '#abd3db'; c.fillRect(44,21,4,1.1);
        c.strokeStyle = '#747c7a'; c.lineWidth = 1.7;
        c.beginPath(); c.moveTo(-16,-11); c.lineTo(-17,-24); c.stroke();
        c.fillStyle = '#b4b6ab'; c.beginPath(); c.ellipse(-18,-25,7,4.3,-.48,0,Math.PI*2); c.fill();
        c.strokeStyle = '#414b50'; c.lineWidth = .75; c.stroke();
    }

    tie(x, y, scale) {
        const c = this.ctx;
        c.save(); c.translate(x,y); c.scale(scale,scale);
        c.strokeStyle='#899ba9'; c.lineWidth=3; c.beginPath(); c.moveTo(-18,0); c.lineTo(18,0); c.stroke();
        for (const side of [-1,1]) {
            this.polygon([[side*15,-23],[side*25,-16],[side*25,16],[side*15,23],[side*11,15],[side*11,-15]],'#101923','#8495a3');
            c.strokeStyle='#4c6071'; c.lineWidth=0.7;
            c.beginPath(); c.moveTo(side*17,-20); c.lineTo(side*17,20); c.moveTo(side*12,0); c.lineTo(side*25,0); c.stroke();
        }
        c.fillStyle='#788b9a'; c.beginPath(); c.arc(0,0,8,0,Math.PI*2); c.fill();
        c.fillStyle='#071321'; c.beginPath(); c.arc(0,0,5.5,0,Math.PI*2); c.fill();
        c.strokeStyle='#839ba8'; c.lineWidth=0.8;
        for(let i=0;i<6;i++) { const a=i/6*Math.PI*2; c.beginPath(); c.moveTo(0,0); c.lineTo(Math.cos(a)*5,Math.sin(a)*5); c.stroke(); }
        c.restore();
    }

    /* ------------------------------------------------------------------
       ORIGINAL DESIGNS made for this portfolio (not based on any film ship).
       All share the scene's key light from the upper left.
       ------------------------------------------------------------------ */

    // Small helper: a soft additive glow.
    glow(x, y, r, rgb, alpha) {
        const c = this.ctx;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(.35, `rgba(${rgb},${alpha * .35})`); g.addColorStop(1, `rgba(${rgb},0)`);
        c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // "Ceiba" courier: a long spindle hull, swept fins and an amber ring drive.
    courier(x, y, scale, angle) {
        const c = this.ctx, t = this.time;
        c.save(); c.translate(x, y); c.rotate(angle); c.scale(scale, scale);
        // Engine plume first, so the hull sits on top of it.
        c.globalCompositeOperation = 'lighter';
        const flicker = this.motion.matches ? 1 : .9 + Math.sin(t * 31) * .05 + Math.sin(t * 17) * .05;
        const plume = c.createLinearGradient(-66, 0, -150, 0);
        plume.addColorStop(0, `rgba(255,196,120,${.75 * flicker})`); plume.addColorStop(.25, `rgba(255,140,60,${.35 * flicker})`); plume.addColorStop(1, 'rgba(255,110,40,0)');
        c.fillStyle = plume; c.beginPath(); c.moveTo(-64, -10); c.quadraticCurveTo(-110, -4, -150, 0); c.quadraticCurveTo(-110, 4, -64, 10); c.closePath(); c.fill();
        this.glow(-66, 0, 30, '255,170,90', .55 * flicker);
        c.globalCompositeOperation = 'source-over';
        // Swept fins (far side darker, near side lit).
        c.fillStyle = '#1d252e';
        c.beginPath(); c.moveTo(-14, 8); c.lineTo(-50, 27); c.lineTo(-58, 25); c.lineTo(-44, 9); c.closePath(); c.fill();
        const finG = c.createLinearGradient(-40, -30, -30, -8);
        finG.addColorStop(0, '#c9cfd3'); finG.addColorStop(1, '#5d6a75');
        c.fillStyle = finG;
        c.beginPath(); c.moveTo(-12, -9); c.lineTo(-46, -31); c.lineTo(-56, -30); c.lineTo(-44, -9); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(235,240,245,.55)'; c.lineWidth = .6; c.beginPath(); c.moveTo(-12, -9); c.lineTo(-46, -31); c.stroke();
        // Hull.
        const hull = c.createLinearGradient(0, -13, 0, 13);
        hull.addColorStop(0, '#e4e7e9'); hull.addColorStop(.38, '#9aa5ae'); hull.addColorStop(.7, '#4a5661'); hull.addColorStop(1, '#1b232c');
        c.fillStyle = hull;
        c.beginPath();
        c.moveTo(78, 0);
        c.bezierCurveTo(60, -6, 34, -10, 8, -11);
        c.lineTo(-52, -12); c.lineTo(-62, -9); c.lineTo(-62, 9); c.lineTo(-52, 12); c.lineTo(8, 11);
        c.bezierCurveTo(34, 10, 60, 6, 78, 0);
        c.closePath(); c.fill();
        // Spine highlight and panel seams.
        c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = .7;
        c.beginPath(); c.moveTo(70, -2.5); c.bezierCurveTo(40, -8, 10, -9.5, -52, -10.5); c.stroke();
        c.strokeStyle = 'rgba(20,28,36,.45)'; c.lineWidth = .6;
        for (const sx of [-38, -18, 4, 26]) { c.beginPath(); c.moveTo(sx, -10.5); c.lineTo(sx, 10.5); c.stroke(); }
        c.fillStyle = 'rgba(20,28,36,.5)';
        for (let i = 0; i < 9; i++) c.fillRect(-46 + i * 6, 3 + (i % 3), 3, 1.2);
        // Cockpit glass with a cool reflection.
        const glass = c.createLinearGradient(42, -7, 58, -2);
        glass.addColorStop(0, '#0b1621'); glass.addColorStop(.55, '#2a5a73'); glass.addColorStop(1, '#a9e3f5');
        c.fillStyle = glass; c.beginPath(); c.moveTo(40, -7.5); c.quadraticCurveTo(52, -7, 61, -3.2); c.lineTo(43, -3.2); c.closePath(); c.fill();
        // Ring drive.
        c.fillStyle = '#2c353f'; c.beginPath(); c.ellipse(-62, 0, 5, 15, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#b8c2c9'; c.lineWidth = 1.4; c.beginPath(); c.ellipse(-62, 0, 5, 15, 0, -Math.PI * .9, -Math.PI * .1); c.stroke();
        c.globalCompositeOperation = 'lighter';
        c.strokeStyle = `rgba(255,190,110,${.85 * flicker})`; c.lineWidth = 1.6; c.beginPath(); c.ellipse(-63.5, 0, 3, 11, 0, 0, Math.PI * 2); c.stroke();
        // Navigation lights: red on the fin, green underneath, slow blink.
        const blink = this.motion.matches ? 1 : (Math.sin(t * 2.4) > .55 ? 1 : .15);
        this.glow(-55, -30, 7, '255,70,70', .9 * blink);
        this.glow(-56, 25, 6, '80,255,150', .8 * (1.15 - blink));
        c.globalCompositeOperation = 'source-over';
        c.restore();
    }

    // "Meridian" orbital library: a lighthouse spire with a turning habitat ring.
    station(x, y, scale) {
        const c = this.ctx, t = this.time;
        const spin = this.motion.matches ? 0 : t * .18;
        c.save(); c.translate(x, y); c.scale(scale, scale);
        const ring = (front) => {
            // Habitat ring drawn in two halves so the spire passes through it.
            const start = front ? 0 : Math.PI, end = front ? Math.PI : Math.PI * 2;
            c.lineWidth = 7; c.strokeStyle = front ? '#7d8a95' : '#3a454f';
            c.beginPath(); c.ellipse(0, 6, 78, 17, 0, start, end); c.stroke();
            c.lineWidth = 1; c.strokeStyle = front ? 'rgba(235,242,248,.6)' : 'rgba(150,165,180,.25)';
            c.beginPath(); c.ellipse(0, 3.5, 78, 17, 0, start, end); c.stroke();
            // Window lights travel around with the rotation.
            for (let i = 0; i < 40; i++) {
                const a = i / 40 * Math.PI * 2 + spin;
                const s = Math.sin(a);
                if (front ? s < 0 : s >= 0) continue;
                const wx = Math.cos(a) * 78, wy = 6 + s * 17;
                c.fillStyle = `rgba(255,214,150,${front ? .85 : .35})`;
                c.fillRect(wx - .8, wy - .8, 1.6, 1.6);
            }
            // Spokes.
            c.strokeStyle = front ? 'rgba(160,172,182,.7)' : 'rgba(90,102,114,.5)'; c.lineWidth = 1.2;
            for (let k = 0; k < 4; k++) {
                const a = k / 4 * Math.PI * 2 + spin + .4, s = Math.sin(a);
                if (front ? s < 0 : s >= 0) continue;
                c.beginPath(); c.moveTo(0, 6); c.lineTo(Math.cos(a) * 76, 6 + s * 16.5); c.stroke();
            }
        };
        ring(false);
        // Solar arrays.
        for (const side of [-1, 1]) {
            c.save(); c.translate(side * 16, -64);
            const panel = c.createLinearGradient(0, -9, 0, 9);
            panel.addColorStop(0, '#2b4a72'); panel.addColorStop(.5, '#16294a'); panel.addColorStop(1, '#0b1528');
            c.fillStyle = panel; c.fillRect(side > 0 ? 4 : -60, -8, 56, 16);
            c.strokeStyle = 'rgba(140,180,230,.35)'; c.lineWidth = .5;
            for (let i = 1; i < 7; i++) { const px = (side > 0 ? 4 : -60) + i * 8; c.beginPath(); c.moveTo(px, -8); c.lineTo(px, 8); c.stroke(); }
            c.beginPath(); c.moveTo(side > 0 ? 4 : -60, 0); c.lineTo(side > 0 ? 60 : -4, 0); c.stroke();
            c.fillStyle = '#9aa6b0'; c.fillRect(side > 0 ? 0 : -4, -1, 4, 2);
            c.restore();
        }
        // Spire.
        const spire = c.createLinearGradient(-6, 0, 6, 0);
        spire.addColorStop(0, '#dfe4e8'); spire.addColorStop(.45, '#8b97a1'); spire.addColorStop(1, '#232c35');
        c.fillStyle = spire;
        c.beginPath(); c.moveTo(-3, -96); c.lineTo(3, -96); c.lineTo(6, -20); c.lineTo(6, 70); c.lineTo(2, 92); c.lineTo(-2, 92); c.lineTo(-6, 70); c.lineTo(-6, -20); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(20,28,36,.5)'; c.lineWidth = .6;
        for (const sy of [-70, -44, -20, 30, 52]) { c.beginPath(); c.moveTo(-6, sy); c.lineTo(6, sy); c.stroke(); }
        // Hub.
        const hub = c.createRadialGradient(-5, 0, 1, 0, 6, 16);
        hub.addColorStop(0, '#e9edf0'); hub.addColorStop(.5, '#7b8792'); hub.addColorStop(1, '#1d252d');
        c.fillStyle = hub; c.beginPath(); c.ellipse(0, 6, 16, 12, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,214,150,.8)';
        for (let i = -2; i <= 2; i++) c.fillRect(i * 4.5 - .8, 4, 1.6, 1.6);
        ring(true);
        // Lighthouse beacon: a slow, warm pulse at the tip.
        c.globalCompositeOperation = 'lighter';
        const pulse = this.motion.matches ? .7 : .45 + Math.max(0, Math.sin(t * 1.3)) * .55;
        this.glow(0, -98, 26, '255,226,170', .7 * pulse);
        this.glow(0, -98, 6, '255,250,235', 1);
        this.glow(0, 93, 5, '120,200,255', .7);
        c.globalCompositeOperation = 'source-over';
        c.restore();
    }

    // Ore convoy: a compact tug towing three glowing cargo pods on a tether.
    convoy(x, y, scale, angle, flip = false) {
        const c = this.ctx, t = this.time;
        // Mirroring (instead of rotating 180°) keeps the key light on top.
        c.save(); c.translate(x, y); c.rotate(angle); c.scale(flip ? -scale : scale, scale);
        const sway = i => this.motion.matches ? 0 : Math.sin(t * .9 + i * 1.3) * 1.6;
        // Tether.
        c.strokeStyle = 'rgba(170,180,190,.55)'; c.lineWidth = .8;
        c.beginPath(); c.moveTo(-20, 0);
        for (let i = 0; i < 3; i++) c.lineTo(-48 - i * 34, sway(i));
        c.stroke();
        // Pods (furthest first).
        for (let i = 2; i >= 0; i--) {
            const px = -48 - i * 34, py = sway(i);
            const pod = c.createLinearGradient(px, py - 10, px, py + 10);
            pod.addColorStop(0, '#a7a49b'); pod.addColorStop(.5, '#5d5a54'); pod.addColorStop(1, '#22211f');
            c.fillStyle = pod;
            c.beginPath(); c.moveTo(px - 13, py - 6); c.lineTo(px - 8, py - 10); c.lineTo(px + 8, py - 10); c.lineTo(px + 13, py - 6);
            c.lineTo(px + 13, py + 6); c.lineTo(px + 8, py + 10); c.lineTo(px - 8, py + 10); c.lineTo(px - 13, py + 6); c.closePath(); c.fill();
            // Hazard band and glowing ore seen through vents.
            c.fillStyle = '#c98a2b'; c.fillRect(px - 13, py - 1.5, 26, 3);
            c.fillStyle = 'rgba(20,20,20,.55)';
            for (let k = 0; k < 4; k++) c.fillRect(px - 11 + k * 6.5, py - 1.5, 3, 3);
            c.globalCompositeOperation = 'lighter';
            this.glow(px, py + 6, 9, '255,120,40', .35);
            c.globalCompositeOperation = 'source-over';
            c.strokeStyle = 'rgba(240,235,220,.4)'; c.lineWidth = .5;
            c.beginPath(); c.moveTo(px - 8, py - 10); c.lineTo(px + 8, py - 10); c.stroke();
        }
        // Tug.
        const tug = c.createLinearGradient(0, -11, 0, 11);
        tug.addColorStop(0, '#d8d4c8'); tug.addColorStop(.45, '#8a8679'); tug.addColorStop(1, '#2a2925');
        c.fillStyle = tug;
        c.beginPath(); c.moveTo(26, -3); c.lineTo(18, -10); c.lineTo(-14, -11); c.lineTo(-20, -6); c.lineTo(-20, 6); c.lineTo(-14, 11); c.lineTo(18, 10); c.lineTo(26, 3); c.closePath(); c.fill();
        c.fillStyle = '#0e1a22'; c.beginPath(); c.moveTo(16, -8); c.lineTo(23, -2.5); c.lineTo(12, -2.5); c.closePath(); c.fill();
        c.fillStyle = 'rgba(150,215,240,.6)'; c.fillRect(17, -5.5, 3, 1);
        c.fillStyle = '#c98a2b'; c.fillRect(-6, -11, 3, 22);
        // Twin engines facing forward (the tug pulls).
        c.globalCompositeOperation = 'lighter';
        const flick = this.motion.matches ? 1 : .85 + Math.sin(t * 27) * .15;
        this.glow(-21, -5, 9, '120,200,255', .7 * flick);
        this.glow(-21, 5, 9, '120,200,255', .7 * flick);
        const blink = this.motion.matches ? 1 : (Math.sin(t * 3) > .7 ? 1 : 0);
        this.glow(0, -12, 5, '255,190,80', blink);
        c.globalCompositeOperation = 'source-over';
        c.restore();
    }

    drawOrbit(sector, dt) {
        const c = this.ctx, w = this.width, h = this.height;
        const mobile = w < 768;
        const drift = this.motion.matches ? 0 : Math.sin(this.time * 0.07) * 8;
        // "Look around" pulls the main world closer to the centre of the frame.
        const ease = this.observeMix * this.observeMix * (3 - 2 * this.observeMix);
        const baseX = w * (mobile ? 0.73 : 0.79), baseY = Math.min(h * 0.3, mobile ? 225 : 280);
        const px = baseX + (w * (mobile ? 0.6 : 0.64) - baseX) * ease + this.camera.x * 0.65;
        const py = baseY + (h * (mobile ? 0.32 : 0.4) - baseY) * ease + this.camera.y * 0.55;
        const r = (mobile ? Math.min(w * 0.22, 100) : Math.min(w * 0.115, 174)) * this.arrival * (1 + ease * (mobile ? .45 : .6));
        if (sector === 'home') { this.deathStar(px, py + drift, r); this.superlaser(px, py + drift, r); }
        else this.sphere(px, py + drift, r, sector);
        if (sector === 'impromptu') this.destroyer(px - r * 0.65, py + r * (mobile ? 0.15 : 0.32), (mobile ? 0.72 : 1.45) * this.arrival * (1 + ease * .16));
        if (sector === 'home' || sector === 'entertaining') {
            this.falcon(w * (mobile ? 0.23 : 0.37) + this.camera.x * 1.25, py + r * 0.35 + drift * 0.7,
                (mobile ? 0.85 : 1.25) * this.arrival * (1 + ease * .25));
        }
        // Original designs, added to selected sectors.
        const still = this.motion.matches;
        if (sector === 'demonstrative' || sector === 'motivational') {
            // The courier crosses slowly in front of the world, then loops.
            const p = still ? .42 : (this.time * .011) % 1;
            const cx = w * (-0.15 + p * 1.3) + this.camera.x * 1.1;
            const cy = py + r * (mobile ? 1.15 : 0.95) - p * r * .5 + (still ? 0 : Math.sin(this.time * .5) * 3);
            this.courier(cx, cy, (mobile ? .55 : .9) * this.arrival, -0.08 - p * .05);
        }
        if (sector === 'persuasive') {
            // An ore convoy drifts away from the volcanic world toward the lower left.
            const p = still ? .35 : (this.time * .008) % 1;
            const cx = px - r * (0.4 + p * 2.6) + this.camera.x * 1.05;
            const cy = py + r * (0.85 + p * 0.9);
            this.convoy(cx, cy, (mobile ? .6 : .95) * this.arrival, -0.3, true);
        }
        if (sector === 'informative') {
            // The library station holds a high orbit to the left of the city world.
            const sx = px - r * (mobile ? 1.75 : 2.15) + this.camera.x * .85;
            const sy = py - r * .05 + (still ? 0 : Math.sin(this.time * .12) * 5);
            this.station(sx, sy, (mobile ? .5 : .78) * this.arrival);
        }
        // A recognisable patrol in the distance, with a slow, continuous flight path.
        const travel = this.motion.matches ? 0.24 : (this.time * 0.009) % 1;
        const shipX = w * (1.2 - travel * 1.4) + this.camera.x;
        this.tie(shipX, h * 0.66 + Math.sin(this.time * 0.13) * (this.motion.matches ? 0 : 13), mobile ? 0.34 : 0.5);
        this.tie(shipX + 64, h * 0.66 - 25, mobile ? 0.23 : 0.34);
        // A very occasional meteor, never a web of cursor connections.
        const meteor = this.time % 23;
        if (!this.motion.matches && meteor > 20 && meteor < 20.75) {
            const t = (meteor - 20) / 0.75, x = w * (0.1 + t * 0.45), y = h * (0.15 + t * 0.18);
            const g = c.createLinearGradient(x,y,x-60,y-22);
            g.addColorStop(0,`rgba(226,239,255,${Math.sin(t*Math.PI)*0.7})`); g.addColorStop(1,'rgba(226,239,255,0)');
            c.strokeStyle=g; c.lineWidth=1; c.beginPath(); c.moveTo(x,y); c.lineTo(x-60,y-22); c.stroke();
        }
        // While observing, extra shooting stars cross the sky at random.
        if (!this.motion.matches && this.observeMix > .5) {
            if (!this.extraMeteor && Math.random() < dt * .45) {
                this.extraMeteor = { t: 0, x: Math.random() * w * .8 + w * .1, y: Math.random() * h * .4, a: .35 + Math.random() * .5, len: 70 + Math.random() * 90 };
            }
            if (this.extraMeteor) {
                const m = this.extraMeteor; m.t += dt / .9;
                const x = m.x + Math.cos(m.a) * m.t * 260, y = m.y + Math.sin(m.a) * m.t * 260;
                const tx = x - Math.cos(m.a) * m.len, ty = y - Math.sin(m.a) * m.len;
                const g = c.createLinearGradient(x, y, tx, ty);
                g.addColorStop(0, `rgba(235,245,255,${Math.sin(Math.min(1, m.t) * Math.PI) * .85})`); g.addColorStop(1, 'rgba(235,245,255,0)');
                c.strokeStyle = g; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, y); c.lineTo(tx, ty); c.stroke();
                if (m.t >= 1) this.extraMeteor = null;
            }
        }
    }

    drawStars() {
        const c = this.ctx, w = this.width, h = this.height;
        if (this.starLayer) c.drawImage(this.starLayer, 0, 0, w, h);
        for (const st of this.brightStars || this.stars) {
            // Fixed celestial coordinates: the cursor changes light, never star positions.
            const x = st.x * w, y = st.y * h;
            const twinkle = this.motion.matches ? .9 : .86 + Math.sin(this.time * .55 + st.phase) * .14;
            c.globalAlpha = st.alpha * twinkle;
            c.fillStyle = st.color; c.beginPath(); c.arc(x, y, st.radius, 0, Math.PI * 2); c.fill();
            if (st.radius > 1.2) {
                c.globalAlpha = st.alpha * twinkle * .16; c.beginPath(); c.arc(x, y, st.radius * 3.6, 0, Math.PI * 2); c.fill();
                // Subtle diffraction spikes on the brightest stars only.
                if (st.radius > 1.4) {
                    const len = st.radius * 7 * twinkle;
                    c.globalAlpha = st.alpha * .32 * twinkle;
                    c.fillRect(x - len, y - .35, len * 2, .7);
                    c.fillRect(x - .35, y - len, .7, len * 2);
                }
            }
        }
        c.globalAlpha = 1;
    }

    makeConstellationMap() {
        // Neighbour links are built once per resize, between stars already in the sky.
        // Only a small, bounded set is animated; no all-pairs work runs during a frame.
        const nodes = this.stars.filter(st => st.radius > .72 && st.alpha > .45).slice(0, 180);
        this.starLinks = [];
        const seen = new Set(), reach = this.width < 768 ? 145 : 210;
        nodes.forEach((a, i) => {
            const near = nodes.map((b, j) => ({b, j, distance: Math.hypot((a.x-b.x)*this.width, (a.y-b.y)*this.height)}))
                .filter(n => n.j !== i && n.distance > 24 && n.distance < reach)
                .sort((a, b) => a.distance - b.distance).slice(0, 2);
            near.forEach(({b, j}) => {
                const key = [Math.min(i,j), Math.max(i,j)].join(':');
                if (seen.has(key)) return;
                seen.add(key);
                this.starLinks.push({a, b, phase: this.hash(i, j) * Math.PI * 2, light: .02});
            });
        });
    }

    drawConstellations(dt) {
        if (!this.patternsEnabled) return;
        const c = this.ctx, w = this.width, h = this.height;
        const observing = document.body.classList.contains('is-observing');
        const still = this.motion.matches;
        // Two unhurried light sweeps keep the sky alive without a mouse, including touch screens.
        const scanX = w * (.5 + Math.sin(this.time * .16) * .43);
        const scanY = h * (.5 + Math.cos(this.time * .11) * .4);
        const px = (this.pointer.x+1)*w/2, py = (this.pointer.y+1)*h/2;
        const touchEcho = this.touchStrength();
        const input = this.pointer.active ? 1 : touchEcho;
        const reach = w < 768 ? 220 : 260;
        c.lineCap = 'round';
        for (const link of this.starLinks) {
            const ax = link.a.x*w, ay = link.a.y*h, bx = link.b.x*w, by = link.b.y*h;
            const mx = (ax+bx)/2, my = (ay+by)/2;
            const cursor = Math.max(0, 1-Math.hypot(mx-px,my-py)/reach)*input;
            const sweep = Math.max(0, 1-Math.hypot(mx-scanX,my-scanY)/(reach*1.15));
            const counterSweep = Math.max(0, 1-Math.hypot(mx-(w-scanX),my-(h-scanY))/reach);
            const breathing = .76 + Math.sin(this.time*.38+link.phase)*.24;
            const automatic = Math.max(sweep, counterSweep*.7)*breathing;
            const autoGain = observing ? .64 : (this.coarse ? .58 : .46);
            const target = still ? .12 : .03 + Math.max(cursor*.82, automatic*autoGain);
            link.light += (target-link.light)*(still ? 1 : 1-Math.exp(-dt*(this.pointer.type === 'touch' ? 7 : 3.8)));
            if (link.light < .035) continue;
            const progress = still ? 1 : Math.min(1, link.light/.2);
            c.strokeStyle = `rgba(164,214,242,${link.light})`; c.lineWidth = .95;
            c.beginPath(); c.moveTo(ax,ay); c.lineTo(ax+(bx-ax)*progress,ay+(by-ay)*progress); c.stroke();
            const glow = Math.min(.88,link.light*1.8);
            for (const [x,y] of [[ax,ay],[bx,by]]) {
                c.fillStyle = `rgba(122,191,233,${glow*.11})`;
                c.beginPath(); c.arc(x,y,6,0,Math.PI*2); c.fill();
                c.fillStyle = `rgba(230,245,255,${glow})`;
                c.beginPath(); c.arc(x,y,1.35,0,Math.PI*2); c.fill();
            }
            if (!still && link.light > .12) {
                const travel = (this.time*.2+link.phase) % 1;
                const t = Math.min(travel,progress);
                c.fillStyle = `rgba(228,246,255,${link.light*.85})`;
                c.beginPath(); c.arc(ax+(bx-ax)*t,ay+(by-ay)*t,1,0,Math.PI*2); c.fill();
            }
        }
    }

    drawHyperspace(dt) {
        const c=this.ctx,w=this.width,h=this.height;
        const cx=w/2+this.camera.x*0.25,cy=h/2+this.camera.y*0.25;
        const extent=Math.hypot(w,h)*0.62;
        // The tunnel fades in over the live sky instead of replacing it in one frame.
        const fade=Math.min(1,this.warp*1.25);
        const tunnel=c.createRadialGradient(cx,cy,4,cx,cy,extent);
        tunnel.addColorStop(0,'#01040a'); tunnel.addColorStop(0.2,'#031326');
        tunnel.addColorStop(0.6,'#06253f'); tunnel.addColorStop(1,'#020b19');
        c.globalAlpha=fade; c.fillStyle=tunnel; c.fillRect(0,0,w,h);
        if(!this.motion.matches && c.createConicGradient) {
            // Slowly turning bands of light give the tunnel a sense of depth.
            const bands=c.createConicGradient(this.time*.22,cx,cy);
            for(let i=0;i<=16;i++) bands.addColorStop(i/16, i%2 ? 'rgba(120,190,255,0.075)' : 'rgba(120,190,255,0)');
            c.globalAlpha=fade*this.warp; c.fillStyle=bands; c.fillRect(0,0,w,h);
            const core=c.createRadialGradient(cx,cy,0,cx,cy,extent*.32);
            core.addColorStop(0,'rgba(1,4,10,1)'); core.addColorStop(.35,'rgba(2,10,22,.85)'); core.addColorStop(1,'rgba(2,10,22,0)');
            c.globalAlpha=fade; c.fillStyle=core; c.fillRect(0,0,w,h);
            const glow=c.createRadialGradient(cx,cy,0,cx,cy,extent*.09);
            glow.addColorStop(0,'rgba(210,236,255,0.5)'); glow.addColorStop(1,'rgba(150,200,255,0)');
            c.globalAlpha=fade*this.warp*.7; c.fillStyle=glow; c.fillRect(cx-extent*.09,cy-extent*.09,extent*.18,extent*.18);
        }
        c.globalAlpha=1;
        if(this.motion.matches) {
            c.globalAlpha=0.3;
            for(let i=0;i<90;i++) {
                const a=i/90*Math.PI*2; c.strokeStyle='#b7e6ff'; c.lineWidth=0.7;
                c.beginPath(); c.moveTo(cx+Math.cos(a)*extent*0.15,cy+Math.sin(a)*extent*0.15);
                c.lineTo(cx+Math.cos(a)*extent,cy+Math.sin(a)*extent); c.stroke();
            }
            c.globalAlpha=1; return;
        }
        // Streaks are grouped by colour, brightness and width: about twenty
        // stroke calls per frame instead of one per star.
        const buckets=this.warpBuckets||(this.warpBuckets=Array.from({length:24},()=>[]));
        for(const b of buckets) b.length=0;
        for(const st of this.warpStars) {
            st.z-=dt*(0.3+this.warp*0.45);
            if(st.z<0.035) st.z+=0.965;
            const radius=(1/st.z-1)*extent*0.08;
            const alpha=Math.min(0.95,radius/extent*1.7)*this.warp;
            if(alpha<.03) continue;
            const tailRadius=Math.max(0,radius-(14+radius*0.45)*this.warp);
            const cos=Math.cos(st.angle),sin=Math.sin(st.angle);
            const width=Math.min(2.6,0.55+(1-st.z)*st.radius*1.5);
            const index=(st.radius>0.7?12:0)+(width>1.3?6:0)+Math.min(5,Math.floor(alpha*6));
            buckets[index].push(cx+cos*tailRadius,cy+sin*tailRadius,cx+cos*radius,cy+sin*radius);
        }
        c.lineCap='round';
        buckets.forEach((pts,index)=>{
            if(!pts.length) return;
            c.strokeStyle=index>=12?'#e5f6ff':'#77bde9';
            c.lineWidth=(index%12)>=6?1.9:0.85;
            c.globalAlpha=((index%6)+0.6)/6;
            c.beginPath();
            for(let i=0;i<pts.length;i+=4){ c.moveTo(pts[i],pts[i+1]); c.lineTo(pts[i+2],pts[i+3]); }
            c.stroke();
        });
        c.globalAlpha=1;
        // No full-screen white flashes: acceleration comes from perspective and streak length.
    }

    animate(now) {
        const dt=Math.min(0.045,this.lastTime?(now-this.lastTime)/1000:1/60);
        this.lastTime=now; this.time+=dt;
        const state=this.getState();
        if(state.sector!==this.previousSector) { this.arrival=this.motion.matches?1:0.55; this.previousSector=state.sector; }
        const smooth=1-Math.exp(-dt*4);
        const observing=document.body.classList.contains('is-observing');
        this.observeMix+=((observing?1:0)-this.observeMix)*(1-Math.exp(-dt*(this.motion.matches?60:2.2)));
        const amplitude=this.motion.matches?0:12;
        // While looking around, the view leans toward the pointer or finger.
        const lean=this.motion.matches||!this.pointer.active?0:this.observeMix*(this.width<768?26:46);
        const targetX=Math.sin(this.time*.045)*amplitude-this.pointer.x*lean;
        const targetY=Math.sin(this.time*.035)*amplitude*.35-this.pointer.y*lean*.6;
        this.camera.x+=(targetX-this.camera.x)*smooth;
        this.camera.y+=(targetY-this.camera.y)*smooth;
        this.warp+=((state.warping?1:0)-this.warp)*(1-Math.exp(-dt*7));
        this.arrival+=(1-this.arrival)*(1-Math.exp(-dt*2.5));
        const c=this.ctx;
        if (state.warping && this.touchCtx && this.touchVisible) {
            this.touchCtx.clearRect(0,0,this.width,this.height);
            this.touchVisible = false;
        }
        c.fillStyle='#02050d'; c.fillRect(0,0,this.width,this.height);
        const tunnelVisible=!this.motion.matches?this.warp>.004:state.warping;
        // Draw the sky until the tunnel fully covers it, so entry and exit crossfade.
        if(!tunnelVisible||this.warp<.8||this.motion.matches&&!state.warping) {
            c.save();
            c.translate(this.width/2,this.height/2);
            c.rotate(this.motion.matches?0:Math.sin(this.time*.018)*.025);
            c.drawImage(this.nebula,-this.width*.625+this.camera.x*.18,-this.height*.625+this.camera.y*.18,this.width*1.25,this.height*1.25);
            c.restore();
            this.drawStars(); this.drawConstellations(dt); this.drawOrbit(state.sector,dt);
            if(!state.warping) this.drawTouchConnections();
        }
        if(tunnelVisible) this.drawHyperspace(dt);
        this.frame=requestAnimationFrame(this.animate);
    }

    start() {
        if(this.frame===null) this.frame=requestAnimationFrame(this.animate);
        // Prepare every planet in the background, nearest sections first.
        const order=['biography','informative','entertaining','demonstrative','persuasive','special-occasion','motivational','impromptu','funeral','farewell'];
        setTimeout(()=>order.forEach(s=>this.queueSurface(s)),900);
    }
}
