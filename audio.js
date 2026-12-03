/* Original generative space score, synthesised live with the Web Audio API.
   No recordings, samples or film melodies: chords, swells and arpeggios are
   generated here, so nothing is downloaded and nothing plays until the visitor asks. */
(() => {
    const AC = window.AudioContext || window.webkitAudioContext;
    const button = document.getElementById('soundToggle');
    if (!AC || !button) { if (button) button.hidden = true; return; }

    const midi = n => 440 * Math.pow(2, (n - 69) / 12);
    // An original modal progression in D minor (MIDI note numbers, low to high).
    const progression = [
        { root: 38, pad: [62, 65, 69, 76] },   // Dm(add9)
        { root: 34, pad: [62, 65, 69, 70] },   // B♭maj7 over its root
        { root: 31, pad: [62, 65, 67, 70] },   // Gm7
        { root: 33, pad: [62, 64, 69, 71] },   // A sus4 → colour
        { root: 38, pad: [62, 65, 69, 74] },   // Dm
        { root: 41, pad: [60, 65, 69, 72] },   // F
        { root: 36, pad: [60, 64, 67, 74] },   // C(add9)
        { root: 33, pad: [61, 64, 69, 73] }    // A major: lift back to the top
    ];
    const BEAT = 60 / 64;             // slow, broad pulse
    const CHORD = BEAT * 8;           // two bars per chord

    let ctx = null, master, musicBus, padFilter, noiseBuffer;
    let playing = false, scheduler = null, nextTime = 0, step = 0, intensity = 0;

    function makeImpulse(seconds, decay) {
        const rate = ctx.sampleRate, length = Math.floor(rate * seconds);
        const buffer = ctx.createBuffer(2, length, rate);
        for (let ch = 0; ch < 2; ch++) {
            const data = buffer.getChannelData(ch);
            for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
        }
        return buffer;
    }

    function init() {
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = 0;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = .02; comp.release.value = .4;
        master.connect(comp).connect(ctx.destination);

        musicBus = ctx.createGain(); musicBus.gain.value = 1;
        const dry = ctx.createGain(); dry.gain.value = .62;
        const reverb = ctx.createConvolver(); reverb.buffer = makeImpulse(5.5, 2.6);
        const wet = ctx.createGain(); wet.gain.value = .62;
        musicBus.connect(dry).connect(master);
        musicBus.connect(reverb).connect(wet).connect(master);

        // Shared, slowly breathing filter for the string-like pad.
        padFilter = ctx.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 900; padFilter.Q.value = .5;
        const lfo = ctx.createOscillator(); lfo.frequency.value = .05;
        const lfoDepth = ctx.createGain(); lfoDepth.gain.value = 380;
        lfo.connect(lfoDepth).connect(padFilter.frequency); lfo.start();
        padFilter.connect(musicBus);

        noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const nd = noiseBuffer.getChannelData(0);
        for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    }

    function envelope(gainNode, t, peak, attack, hold, release) {
        const g = gainNode.gain;
        g.setValueAtTime(0.0001, t);
        g.exponentialRampToValueAtTime(peak, t + attack);
        g.setValueAtTime(peak, t + attack + hold);
        g.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    }

    function padVoice(note, t, dur, pan) {
        const out = ctx.createGain();
        const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        for (const detune of [-7, 6]) {
            const o = ctx.createOscillator(); o.type = 'sawtooth';
            o.frequency.value = midi(note); o.detune.value = detune + (Math.random() - .5) * 3;
            o.connect(out); o.start(t); o.stop(t + dur + 4.2);
        }
        envelope(out, t, .028, 2.4, Math.max(.1, dur - 2.4), 4);
        if (panner) { panner.pan.value = pan; out.connect(panner).connect(padFilter); } else out.connect(padFilter);
    }

    function bass(note, t, dur) {
        const out = ctx.createGain();
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = midi(note);
        const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = midi(note + 12);
        const g2 = ctx.createGain(); g2.gain.value = .25;
        o.connect(out); o2.connect(g2).connect(out);
        o.start(t); o2.start(t); o.stop(t + dur + 3); o2.stop(t + dur + 3);
        envelope(out, t, .16, 1.2, dur - 1.2, 2.6);
        out.connect(musicBus);
    }

    // Warm brass-like swell: filtered saws whose filter opens and closes.
    function swell(root, t) {
        const out = ctx.createGain();
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.2;
        f.frequency.setValueAtTime(260, t);
        f.frequency.linearRampToValueAtTime(1500 + intensity * 900, t + 2.2);
        f.frequency.linearRampToValueAtTime(420, t + 6.5);
        for (const interval of [0, 7, 12]) {
            const o = ctx.createOscillator(); o.type = 'sawtooth';
            o.frequency.value = midi(root + 24 + interval); o.detune.value = (Math.random() - .5) * 8;
            o.connect(f); o.start(t); o.stop(t + 7.5);
        }
        envelope(out, t, .05, 2, 1.8, 3.4);
        f.connect(out).connect(musicBus);
    }

    // Soft timpani-style hit: pitched sine drop plus a short band of noise.
    function timpani(note, t, level = .5) {
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(midi(note) * 1.5, t);
        o.frequency.exponentialRampToValueAtTime(midi(note), t + .12);
        const g = ctx.createGain(); envelope(g, t, level * .5, .006, .05, 2.2);
        o.connect(g).connect(musicBus); o.start(t); o.stop(t + 2.6);
        const n = ctx.createBufferSource(); n.buffer = noiseBuffer;
        const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 380;
        const ng = ctx.createGain(); envelope(ng, t, level * .22, .004, .02, .5);
        n.connect(nf).connect(ng).connect(musicBus); n.start(t); n.stop(t + .8);
    }

    // Celesta/harp-like notes: a sine with a bright, quick-decaying overtone.
    function bell(note, t, level = .04) {
        const out = ctx.createGain();
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = midi(note);
        const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = midi(note) * 3.01;
        const g2 = ctx.createGain(); envelope(g2, t, level * .35, .003, .02, .6);
        o.connect(out); o2.connect(g2).connect(out);
        o.start(t); o2.start(t); o.stop(t + 3); o2.stop(t + 1);
        envelope(out, t, level, .004, .05, 2.4);
        const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (p) { p.pan.value = (Math.random() - .5) * .9; out.connect(p).connect(musicBus); } else out.connect(musicBus);
    }

    function scheduleChord(t) {
        const chord = progression[step % progression.length];
        const phraseStart = step % 4 === 0;
        chord.pad.forEach((n, i) => padVoice(n, t, CHORD, (i / (chord.pad.length - 1) - .5) * .8));
        padVoice(chord.pad[0] - 12, t, CHORD, 0);
        bass(chord.root, t, CHORD);
        if (phraseStart) timpani(chord.root + 12, t, .55);
        if (step % 2 === 1 || intensity > .5) swell(chord.root, t + BEAT * 2);
        if (step % 8 === 7) { timpani(chord.root + 12, t + CHORD - BEAT, .35); timpani(chord.root + 12, t + CHORD - BEAT / 2, .45); }
        // Sparse arpeggio: chord tones in the upper register, never a fixed melody.
        const tones = chord.pad.map(n => n + 12);
        const density = .35 + intensity * .4;
        for (let b = 0; b < 8; b++) {
            if (Math.random() > density) continue;
            const note = tones[(b + step) % tones.length] + (Math.random() < .2 ? 12 : 0);
            bell(note, t + b * BEAT + (Math.random() < .3 ? BEAT / 2 : 0));
        }
        step++;
    }

    function tick() {
        while (nextTime < ctx.currentTime + 1.5) { scheduleChord(nextTime); nextTime += CHORD; }
    }

    function whoosh(rise = true) {
        if (!ctx || !playing) return;
        const t = ctx.currentTime;
        const n = ctx.createBufferSource(); n.buffer = noiseBuffer; n.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
        f.frequency.setValueAtTime(rise ? 180 : 2600, t);
        f.frequency.exponentialRampToValueAtTime(rise ? 3200 : 160, t + 1.4);
        const g = ctx.createGain(); envelope(g, t, .12, rise ? 1 : .15, .1, rise ? .9 : 1.4);
        n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + 2.8);
        timpani(38 + 12, t + (rise ? 1.05 : .05), .45);
    }

    function setIntensity(value) {
        intensity = value;
        if (!ctx) return;
        padFilter.frequency.cancelScheduledValues(ctx.currentTime);
        padFilter.frequency.setTargetAtTime(900 + value * 1300, ctx.currentTime, 1.2);
    }

    function updateButton() {
        button.setAttribute('aria-pressed', String(playing));
        button.setAttribute('aria-label', playing ? 'Pause background music' : 'Play background music');
        button.classList.toggle('playing', playing);
    }

    let videoActive = false;

    async function play() {
        if (!ctx) init();
        await ctx.resume();
        playing = true; updateButton();
        const muteBtn = document.getElementById('soundSnackMute');
        if (muteBtn) muteBtn.hidden = false;
        if (!scheduler) {
            nextTime = ctx.currentTime + .15;
            tick(); scheduler = setInterval(tick, 400);
        }
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(Math.max(.0001, master.gain.value), ctx.currentTime);
        master.gain.linearRampToValueAtTime(videoActive ? .0001 : .42, ctx.currentTime + 3);
        try { localStorage.setItem('mario-sound', 'on'); } catch (_) {}
    }

    function pause(remember = true) {
        if (!ctx) return;
        playing = false; updateButton();
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
        master.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 1.2);
        setTimeout(() => {
            if (playing) return;
            clearInterval(scheduler); scheduler = null; step = 0;
            ctx.suspend();
        }, 1300);
        if (remember) { try { localStorage.setItem('mario-sound', 'off'); } catch (_) {} }
    }

    button.addEventListener('click', () => { armed = false; hideSnack(); playing ? pause() : play(); });

    /* Auto-start: browsers only allow sound after the visitor touches the page, so
       the music is armed on load and begins with the first tap, click or key press.
       A snackbar explains it and offers a one-tap mute. Muting is remembered. */
    const snack = document.getElementById('soundSnackbar');
    const snackText = document.getElementById('soundSnackText');
    let armed = false, snackTimer = null;
    function showSnack(text, ms) {
        if (!snack) return;
        snackText.textContent = text; snack.hidden = false;
        requestAnimationFrame(() => snack.classList.add('visible'));
        clearTimeout(snackTimer);
        if (ms) snackTimer = setTimeout(hideSnack, ms);
    }
    function hideSnack() {
        if (!snack) return;
        snack.classList.remove('visible');
        clearTimeout(snackTimer);
        setTimeout(() => { if (!snack.classList.contains('visible')) snack.hidden = true; }, 400);
    }
    let pref = null;
    try { pref = localStorage.getItem('mario-sound'); } catch (_) {}
    if (pref !== 'off') {
        armed = true;
        setTimeout(() => showSnack('Original music starts when you tap the page. Tap the speaker above to mute.', 0), 1200);
        const startOnGesture = e => {
            if (!armed) return;
            if (e.target.closest && e.target.closest('#soundToggle, #soundSnackbar, [data-transmission-video]')) return;
            armed = false;
            play().then(() => showSnack('Music on. Tap the speaker above to mute.', 5000));
            ['pointerdown', 'keydown', 'touchend'].forEach(type => window.removeEventListener(type, startOnGesture, true));
        };
        ['pointerdown', 'keydown', 'touchend'].forEach(type => window.addEventListener(type, startOnGesture, true));
    }
    document.getElementById('soundSnackMute')?.addEventListener('click', () => {
        armed = false;
        if (playing) pause(); else { try { localStorage.setItem('mario-sound', 'off'); } catch (_) {} }
        showSnack('Music muted. The speaker at the top turns it back on.', 3500);
        document.getElementById('soundSnackMute').hidden = true;
    });
    document.getElementById('soundSnackClose')?.addEventListener('click', hideSnack);
    document.addEventListener('visibilitychange', () => {
        if (!ctx || !playing) return;
        if (document.hidden) ctx.suspend(); else ctx.resume();
    });

    window.spaceScore = {
        hyperspace(active) { setIntensity(active ? 1 : 0); whoosh(active); },
        jump() { whoosh(true); },
        cue(kind) { setIntensity(kind === 'observe' ? .35 : 0); },
        setVideoActive(active) {
            videoActive = active;
            if (!playing) return;
            const now = ctx.currentTime;
            if (typeof master.gain.cancelAndHoldAtTime === 'function') {
                master.gain.cancelAndHoldAtTime(now);
            } else {
                const level = master.gain.value;
                master.gain.cancelScheduledValues(now);
                master.gain.setValueAtTime(level, now);
            }
            master.gain.linearRampToValueAtTime(active ? .0001 : .42, now + .25);
        },
        get playing() { return playing; }
    };
    updateButton();
})();
