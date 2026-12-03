/* Local interactions: reading size, Kyber persistence, keyboard accessibility, Inter shirt flip, scroll reveals. */
document.addEventListener('DOMContentLoaded', () => {
    const safeRead = key => { try { return localStorage.getItem(key); } catch (_) { return null; } };
    const safeSave = (key, value) => { try { localStorage.setItem(key, value); } catch (_) {} };
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const $ = id => document.getElementById(id);

    /* ---------- Reading size ---------- */
    const readingButtons = [...document.querySelectorAll('[data-reading-toggle]')];
    function setReading(large) {
        document.body.classList.toggle('large-reading', large);
        readingButtons.forEach(btn => {
            btn.setAttribute('aria-pressed', String(large));
            const label = btn.querySelector('.reading-text');
            if (label) label.textContent = large ? 'Standard reading text' : 'Larger reading text';
        });
    }
    setReading(safeRead('mario-speech-large-reading') === 'true');
    readingButtons.forEach(btn => btn.addEventListener('click', () => {
        const large = !document.body.classList.contains('large-reading');
        setReading(large);
        safeSave('mario-speech-large-reading', String(large));
    }));

    /* ---------- Restore saved Kyber crystal ---------- */
    const storedCrystal = safeRead('mario-speech-kyber');
    const kyberButtons = [...document.querySelectorAll('.kyber-btn')];
    const storedButton = kyberButtons.find(btn => btn.dataset.crystal === storedCrystal);
    if (storedButton) storedButton.click();

    kyberButtons.forEach((button, i) => {
        button.addEventListener('keydown', e => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
            e.preventDefault();
            const next = (i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + kyberButtons.length) % kyberButtons.length;
            kyberButtons[next].focus();
            kyberButtons[next].click();
        });
        button.addEventListener('click', () => {
            queueMicrotask(() => kyberButtons.forEach(b => b.setAttribute('aria-pressed', String(b.classList.contains('active')))));
        });
    });

    /* ---------- Keyboard support for lightsabers & decorative holograms ---------- */
    for (const el of document.querySelectorAll('.lightsaber-assembly, .maul-double-saber-divider')) {
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', el.classList.contains('maul-double-saber-divider') ? 'Ignite or retract the double-bladed lightsaber' : 'Ignite or retract this lightsaber');
        el.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                el.click();
            }
        });
    }

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && $('mainNav')?.classList.contains('open')) {
            $('mainNav').classList.remove('open');
            $('mobileMenuBtn')?.setAttribute('aria-expanded', 'false');
            $('mobileMenuBtn')?.setAttribute('aria-label', 'Open Navigation');
            $('mobileMenuBtn')?.focus();
        }
    });

    /* ---------- Inter Milan shirt front/back toggle (purely visual) ---------- */
    const gallery = $('interGallery');
    const museumToggle = $('museumViewToggle');
    if (gallery && museumToggle) {
        museumToggle.addEventListener('click', e => {
            const fronts = gallery.classList.toggle('show-fronts');
            e.currentTarget.setAttribute('aria-pressed', String(fronts));
            e.currentTarget.textContent = fronts ? 'Show names & numbers ↻' : 'Show shirt fronts ↻';
        });
    }

    /* ---------- Gentle reveal on scroll ---------- */
    const revealTargets = document.querySelectorAll('.sector-top-banner, .holocron-panel, .special-sector-module, .holocron-theater-frame, .vader-corridor-section, .institutional-base, .inter-museum, .section-heading-block, .telemetry-strip, .sector-jump-bar, .speech-index-section, .kyber-compact-bar');
    if (!reducedMotion.matches && 'IntersectionObserver' in window) {
        document.documentElement.classList.add('reveal-ready');
        const io = new IntersectionObserver(entries => entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('is-visible');
                io.unobserve(entry.target);
            }
        }), { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
        revealTargets.forEach(el => io.observe(el));
    }

    /* ---------- Soft pointer spotlight on cards (desktop only) ---------- */
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
        document.addEventListener('pointermove', e => {
            const card = e.target.closest?.('.holocron-panel, .special-sector-module, .speech-holo-card');
            if (!card) return;
            const r = card.getBoundingClientRect();
            card.style.setProperty('--mx', `${e.clientX - r.left}px`);
            card.style.setProperty('--my', `${e.clientY - r.top}px`);
        }, { passive: true });
    }
});
