/** Galactic speech portfolio: navigation, hyperspace transitions, and adaptive video theater. */
document.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('galaxyCanvas');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const speeches = Array.isArray(window.SPEECH_PORTFOLIO_DATA) ? window.SPEECH_PORTFOLIO_DATA : [];
    let pageJumpWarp = false;
    let manualCockpitWarp = false;
    let activeSectorId = 'home';
    let observingOrbit = false;
    let immersiveFocus = null;

    const sectorPlanets = {
        home: {
            code: 'ORBITAL SECTOR 01 // DS-1 DEEP SPACE',
            name: 'DEATH STAR ORBIT',
            type: 'deathstar'
        }
    };
    for (const sp of speeches) {
        sectorPlanets[sp.slug] = {
            code: sp.sectorCode,
            name: sp.planet.toUpperCase(),
            type: 'planet'
        };
    }

    const scene = new GalacticScene(canvas, () => ({
        warping: pageJumpWarp || manualCockpitWarp,
        sector: activeSectorId
    }));
    scene.start();

    const portfolioLayers = [
        document.getElementById('siteHeader'),
        document.getElementById('sectorViews'),
        document.getElementById('siteFooter')
    ];

    function pauseActiveVideos() {
        document.querySelectorAll('video').forEach(v => {
            if (!v.paused) v.pause();
        });
        window.spaceScore?.setVideoActive(false);
    }

    function syncImmersiveState() {
        const immersive = pageJumpWarp || manualCockpitWarp || observingOrbit;
        document.body.classList.toggle('is-jumping', pageJumpWarp);
        document.body.classList.toggle('is-cruising', manualCockpitWarp);
        document.body.classList.toggle('is-observing', observingOrbit);
        portfolioLayers.forEach(el => { if (el) el.inert = immersive; });
        if (immersive) pauseActiveVideos();
    }

    /* =========================================================
       1. OBSERVATION ("LOOK AROUND") & KEYBOARD TRAPS
       ========================================================= */
    const orbitControls = document.getElementById('orbitControls');
    const returnToPortfolio = document.getElementById('returnToPortfolio');
    const togglePureViewBtn = document.getElementById('togglePureViewBtn');
    const exitHyperspaceBtn = document.getElementById('exitHyperspaceBtn');

    function setObservation(active) {
        observingOrbit = active;
        if (active) {
            immersiveFocus = document.activeElement;
            const caption = document.querySelector('.sector-page.active .orbital-window-caption');
            if (caption) {
                document.getElementById('orbitWorldEyebrow').textContent = caption.querySelector('.orbit-eyebrow')?.textContent || '';
                document.getElementById('orbitWorldTitle').textContent = caption.querySelector('.orbit-window-title')?.textContent || '';
            }
        }
        window.spaceScore?.cue(active ? 'observe' : 'return');
        orbitControls.hidden = !active;
        syncImmersiveState();
        if (active) returnToPortfolio.focus({ preventScroll: true });
        else if (immersiveFocus && immersiveFocus.isConnected) immersiveFocus.focus({ preventScroll: true });
    }

    document.querySelectorAll('[data-observe]').forEach(btn => btn.addEventListener('click', () => setObservation(true)));
    returnToPortfolio?.addEventListener('click', () => setObservation(false));

    /* =========================================================
       2. CONTINUOUS HYPERSPACE TUNNEL MODE
       ========================================================= */
    const manualHyperspaceBtn = document.getElementById('manualHyperspaceBtn');
    const heroEngageHyperBtn = document.getElementById('heroEngageHyperBtn');
    const cockpitOverlay = document.getElementById('cockpitOverlay');
    const hyperBtnLabel = document.getElementById('hyperBtnLabel');

    function setManualHyperspace(active) {
        if (pageJumpWarp) return;
        manualCockpitWarp = active;
        window.spaceScore?.hyperspace(active);
        if (active) {
            immersiveFocus = document.activeElement;
            document.body.classList.add('cockpit-pure-window');
        } else {
            document.body.classList.remove('cockpit-pure-window');
            scene.arrival = reducedMotion.matches ? 1 : 0.55;
        }
        cockpitOverlay.classList.toggle('active', active);
        cockpitOverlay.setAttribute('aria-hidden', String(!active));
        cockpitOverlay.inert = !active;
        manualHyperspaceBtn.classList.toggle('active', active);
        manualHyperspaceBtn.setAttribute('aria-pressed', String(active));
        hyperBtnLabel.textContent = active ? 'Exit' : 'Hyperspace';
        togglePureViewBtn.setAttribute('aria-pressed', String(active));
        syncImmersiveState();
        if (active) exitHyperspaceBtn.focus({ preventScroll: true });
        else if (immersiveFocus && immersiveFocus.isConnected) immersiveFocus.focus({ preventScroll: true });
    }
    if (cockpitOverlay) cockpitOverlay.inert = true;

    manualHyperspaceBtn?.addEventListener('click', () => setManualHyperspace(!manualCockpitWarp));
    heroEngageHyperBtn?.addEventListener('click', () => setManualHyperspace(true));
    exitHyperspaceBtn?.addEventListener('click', () => setManualHyperspace(false));
    togglePureViewBtn?.addEventListener('click', () => {
        const pure = document.body.classList.toggle('cockpit-pure-window');
        togglePureViewBtn.setAttribute('aria-pressed', String(pure));
    });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            if (manualCockpitWarp) setManualHyperspace(false);
            if (observingOrbit) setObservation(false);
            closeSpeechesDropdown();
        }
        if (e.key === 'Tab' && manualCockpitWarp) {
            const controls = [togglePureViewBtn, exitHyperspaceBtn];
            const at = controls.indexOf(document.activeElement);
            e.preventDefault();
            controls[(at + (e.shiftKey ? -1 : 1) + controls.length) % controls.length].focus();
        } else if (e.key === 'Tab' && observingOrbit) {
            const controls = [document.getElementById('skyPatternToggle'), returnToPortfolio];
            const at = controls.indexOf(document.activeElement);
            e.preventDefault();
            controls[(at + (e.shiftKey ? -1 : 1) + controls.length) % controls.length].focus();
        }
    });

    /* =========================================================
       3. HYDRATE 10 SPEECH MENUS, HOME GRID & VIDEO SLOTS
       ========================================================= */
    const speechesMenuBtn = document.getElementById('speechesMenuBtn');
    const speechesDropdown = document.getElementById('speechesDropdown');
    const mobileSpeechesList = document.getElementById('mobileSpeechesList');
    const speechIndexGrid = document.getElementById('speechIndexGrid');
    const speechReadyCounter = document.getElementById('speechReadyCounter');

    function closeSpeechesDropdown() {
        if (!speechesDropdown || !speechesMenuBtn) return;
        speechesDropdown.hidden = true;
        speechesMenuBtn.setAttribute('aria-expanded', 'false');
    }

    function openSpeechesDropdown() {
        if (!speechesDropdown || !speechesMenuBtn) return;
        speechesDropdown.hidden = false;
        speechesMenuBtn.setAttribute('aria-expanded', 'true');
    }

    speechesMenuBtn?.addEventListener('click', e => {
        e.stopPropagation();
        if (speechesDropdown.hidden) openSpeechesDropdown();
        else closeSpeechesDropdown();
    });

    document.addEventListener('click', e => {
        if (speechesDropdown && !speechesDropdown.hidden && !e.target.closest('.nav-speeches-wrap')) {
            closeSpeechesDropdown();
        }
    });

    function buildSpeechMenusAndGrid() {
        let readyCount = 0;
        if (speechesDropdown) speechesDropdown.replaceChildren();
        if (mobileSpeechesList) mobileSpeechesList.replaceChildren();
        if (speechIndexGrid) speechIndexGrid.replaceChildren();

        for (const sp of speeches) {
            const hasVideo = Boolean(sp.video && sp.video.src);
            if (hasVideo) readyCount++;

            if (speechesDropdown) {
                const a = document.createElement('a');
                a.href = `#${sp.slug}`;
                a.className = 'speech-drop-item';
                a.dataset.target = sp.slug;
                a.innerHTML = `<span class="speech-drop-code">${sp.code}</span>
                    <span class="speech-drop-meta">
                        <span class="speech-drop-title">${sp.title}</span>
                        <span class="speech-drop-planet">${sp.planet}</span>
                    </span>
                    <span class="speech-status-dot${hasVideo ? ' is-ready' : ''}" title="${hasVideo ? 'Video uploaded' : 'Pending video'}"></span>`;
                speechesDropdown.appendChild(a);
            }

            if (mobileSpeechesList) {
                const li = document.createElement('li');
                li.innerHTML = `<a href="#${sp.slug}" class="nav-link" data-target="${sp.slug}">
                    <span class="nav-mobile-left"><span class="nav-mobile-code">${sp.code}</span><span>${sp.title}</span></span>
                    <span class="speech-status-dot${hasVideo ? ' is-ready' : ''}" aria-hidden="true"></span>
                </a>`;
                mobileSpeechesList.appendChild(li);
            }

            if (speechIndexGrid) {
                const card = document.createElement('button');
                card.type = 'button';
                card.className = 'speech-holo-card';
                card.dataset.target = sp.slug;
                card.innerHTML = `<div class="speech-card-top">
                        <span>SPEECH ${sp.code}</span>
                        <span class="speech-status-dot${hasVideo ? ' is-ready' : ''}" aria-hidden="true"></span>
                    </div>
                    <h3 class="speech-card-title">${sp.title}</h3>
                    <div class="speech-card-bottom">
                        <span>${sp.planet}</span>
                        <span>${hasVideo && sp.video.duration ? sp.video.duration : '→'}</span>
                    </div>`;
                speechIndexGrid.appendChild(card);
            }
        }

        if (speechReadyCounter) {
            speechReadyCounter.textContent = `${readyCount} / ${speeches.length} UPLOADED`;
        }
    }

    function hydrateSpeechTheaters() {
        for (const sp of speeches) {
            const slot = document.querySelector(`[data-speech-slot="${sp.slug}"]`);
            if (!slot) continue;

            const hasVideo = Boolean(sp.video && sp.video.src);
            if (!hasVideo) {
                slot.innerHTML = `<div class="holocron-theater-frame">
                    <div class="theater-top-hud">
                        <span class="hud-rec-status"><i class="red-rec-dot"></i> SPEECH ${sp.code} · ${sp.title.toUpperCase()}</span>
                        <span class="hud-speaker">${sp.planet.toUpperCase()}</span>
                    </div>
                    <div class="theater-screen-standby grand-chamber">
                        <div class="chamber-laser-sweep"></div>
                        <div class="chamber-astrogation-icon large-icon">
                            <div class="astro-circle c1"></div>
                            <div class="astro-circle c2"></div>
                            <span class="astro-core">▶</span>
                        </div>
                        <span class="chamber-code">SPEECH ${sp.code} / 10</span>
                        <h3 class="chamber-title">Awaiting video</h3>
                        <div class="chamber-status-pill">COMING SOON</div>
                    </div>
                </div>`;
                continue;
            }

            const v = sp.video;
            const aspectClass = v.aspect === 'landscape' ? 'is-landscape' : 'is-portrait';
            const posterAttr = v.poster ? `poster="${v.poster}"` : '';
            const durationChip = v.duration ? `<span class="speech-duration-chip">${v.duration}</span>` : '';

            slot.innerHTML = `<div class="holocron-theater-frame" data-speech-player>
                <div class="speech-video-meta-bar">
                    <span class="hud-rec-status"><i class="red-rec-dot"></i> SPEECH ${sp.code} · ${sp.title.toUpperCase()}</span>
                    ${durationChip}
                </div>
                <div class="video-transmission-window ${aspectClass}">
                    <div class="transmission-sweep chamber-laser-sweep" aria-hidden="true"></div>
                    <video playsinline preload="metadata" ${posterAttr} data-src="${v.src}" aria-label="${sp.title}" tabindex="0"></video>
                    <button type="button" class="evidence-btn" data-video-start><span aria-hidden="true">▶</span> Play speech</button>
                </div>
                <p class="video-transmission-status" data-video-status role="status"></p>
            </div>`;

            const panel = slot.querySelector('[data-speech-player]');
            const video = panel.querySelector('video');
            const play = panel.querySelector('[data-video-start]');
            const status = panel.querySelector('[data-video-status]');

            play.addEventListener('click', async () => {
                play.disabled = true;
                play.hidden = true;
                video.controls = true;
                status.textContent = 'Loading video…';
                if (!video.src) video.src = video.dataset.src;
                try {
                    await video.play();
                    status.textContent = '';
                    video.focus({ preventScroll: true });
                } catch {
                    status.textContent = video.error ? 'The video could not load.' : 'Press Play to start.';
                }
            });

            video.addEventListener('error', () => {
                status.textContent = 'The video could not load.';
            });
            video.addEventListener('play', () => {
                play.hidden = true;
                video.controls = true;
                status.textContent = '';
                window.spaceScore?.setVideoActive(true);
            });
            for (const ev of ['pause', 'ended', 'error']) {
                video.addEventListener(ev, () => window.spaceScore?.setVideoActive(false));
            }
        }
    }

    buildSpeechMenusAndGrid();
    hydrateSpeechTheaters();

    /* =========================================================
       4. MULTI-PAGE ROUTER + PLANETARY ARRIVAL TRIGGER
       ========================================================= */
    const pages = document.querySelectorAll('.sector-page');
    const hyperspaceHud = document.getElementById('hyperspaceHud');
    const hyperDestText = document.getElementById('hyperDestText');
    const mainNav = document.getElementById('mainNav');
    const mobileMenuBtn = document.getElementById('mobileMenuBtn');
    const orbSysCode = document.getElementById('orbSysCode');
    const orbSysName = document.getElementById('orbSysName');

    let jumping = false;

    function jumpToSector(target, animateJump = true) {
        if (!target || target === activeSectorId || jumping) return;
        const nextEl = document.getElementById(`page-${target}`);
        if (!nextEl) return;

        pauseActiveVideos();
        closeSpeechesDropdown();
        mainNav?.classList.remove('open');
        mobileMenuBtn?.setAttribute('aria-expanded', 'false');
        mobileMenuBtn?.setAttribute('aria-label', 'Open Navigation');

        const planetCfg = sectorPlanets[target] || sectorPlanets.home;
        const arrive = () => {
            pages.forEach(p => p.classList.remove('active'));
            nextEl.classList.add('active');
            document.querySelectorAll('.nav-link, .speech-drop-item').forEach(link => {
                const selected = link.dataset.target === target;
                link.classList.toggle('active', selected);
                if (selected) link.setAttribute('aria-current', 'page');
                else link.removeAttribute('aria-current');
            });
            if (speechesMenuBtn) {
                speechesMenuBtn.classList.toggle('has-active', target !== 'home');
            }
            activeSectorId = target;
            if (orbSysCode) orbSysCode.textContent = planetCfg.code;
            if (orbSysName) orbSysName.textContent = planetCfg.name;
            window.scrollTo({ top: 0, behavior: 'instant' });
            history.replaceState(null, '', `#${target}`);
        };

        if (animateJump && !reducedMotion.matches) {
            jumping = true;
            pageJumpWarp = true;
            syncImmersiveState();
            scene.queueSurface(target, true);
            window.spaceScore?.jump();
            setTimeout(arrive, 600);
            setTimeout(() => {
                pageJumpWarp = false;
                syncImmersiveState();
                if (hyperDestText) hyperDestText.textContent = planetCfg.name;
                hyperspaceHud?.classList.add('active');
                const heading = nextEl.querySelector('h1, h2');
                if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
                jumping = false;
                setTimeout(() => hyperspaceHud?.classList.remove('active'), 1100);
            }, 1150);
        } else {
            arrive();
        }
    }

    document.addEventListener('click', e => {
        const trigger = e.target.closest('[data-target]');
        if (!trigger) return;
        e.preventDefault();
        jumpToSector(trigger.getAttribute('data-target'), true);
    });

    const startHash = window.location.hash.replace('#', '');
    if (startHash && document.getElementById(`page-${startHash}`)) {
        jumpToSector(startHash, false);
    }
    window.addEventListener('hashchange', () => {
        jumpToSector(window.location.hash.slice(1) || 'home', false);
    });

    if (mobileMenuBtn && mainNav) {
        mobileMenuBtn.addEventListener('click', () => {
            const open = mainNav.classList.toggle('open');
            mobileMenuBtn.setAttribute('aria-expanded', String(open));
            mobileMenuBtn.setAttribute('aria-label', open ? 'Close Navigation' : 'Open Navigation');
        });
    }

    /* =========================================================
       5. DECORATIVE STAR WARS & INTER MILAN SETPIECES
       ========================================================= */
    const vaderCorridor = document.getElementById('vaderCorridor');
    const vaderStage = document.getElementById('vaderStage');
    const vaderStatusText = document.getElementById('vaderStatusText');

    function toggleVaderHallway() {
        if (!vaderCorridor) return;
        const ignited = vaderCorridor.classList.toggle('vader-ignited');
        vaderStage?.setAttribute('aria-pressed', String(ignited));
        if (vaderStatusText) {
            vaderStatusText.textContent = ignited
                ? 'ROGUE ONE (2016) · TAP TO EXTINGUISH'
                : 'TAP TO IGNITE';
        }
    }

    if (vaderStage) {
        vaderStage.addEventListener('click', toggleVaderHallway);
        vaderStage.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleVaderHallway(); }
        });
    }

    if (vaderCorridor) {
        const vaderObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    setTimeout(() => {
                        vaderCorridor.classList.add('vader-ignited');
                        vaderStage?.setAttribute('aria-pressed', 'true');
                        if (vaderStatusText) vaderStatusText.textContent = 'ROGUE ONE (2016) · TAP TO EXTINGUISH';
                    }, 450);
                    vaderObserver.disconnect();
                }
            });
        }, { threshold: 0.4 });
        vaderObserver.observe(vaderCorridor);
    }

    const grievousHoloStage = document.getElementById('grievousHoloStage');
    const grievousRack = document.getElementById('grievousRack');
    if (grievousHoloStage && grievousRack) {
        const triggerGrievous = () => {
            const retracted = grievousRack.classList.toggle('retracted');
            grievousHoloStage.setAttribute('aria-pressed', String(!retracted));
            if (!retracted) {
                grievousRack.classList.add('spinning');
                setTimeout(() => grievousRack.classList.remove('spinning'), 700);
            }
        };
        grievousHoloStage.addEventListener('click', triggerGrievous);
        grievousHoloStage.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerGrievous(); }
        });
    }

    const heroLightsaber = document.getElementById('heroLightsaber');
    const kyberBtns = document.querySelectorAll('.kyber-btn');
    if (heroLightsaber) {
        heroLightsaber.addEventListener('click', () => heroLightsaber.classList.toggle('ignited'));
    }

    kyberBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            kyberBtns.forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            const crystal = btn.getAttribute('data-crystal');
            document.documentElement.setAttribute('data-kyber', crystal);
            try { localStorage.setItem('mario-speech-kyber', crystal); } catch (_) {}
        });
    });

    document.querySelectorAll('.maul-double-saber-divider').forEach((maulSaber) => {
        maulSaber.addEventListener('click', () => maulSaber.classList.toggle('retracted'));
    });

    document.querySelectorAll('[data-holo-orb]').forEach((orb) => {
        orb.addEventListener('click', () => {
            orb.classList.toggle('is-spun');
        });
    });
});
