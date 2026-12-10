(function () {
  const root = document.documentElement;
  const themeBtn = document.getElementById('btn-theme');
  const savedTheme = localStorage.getItem('bd-guide-theme');
  const initialTheme = savedTheme || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    if (themeBtn) themeBtn.textContent = theme === 'light' ? 'Dark' : 'Light';
    localStorage.setItem('bd-guide-theme', theme);
  }
  applyTheme(initialTheme);
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      applyTheme(root.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
    });
  }

  // Lightweight 60fps 3D Canvas Depth Field
  const heroCanvas = document.getElementById('hero-canvas');
  if (heroCanvas && !reducedMotion) {
    const ctx = heroCanvas.getContext('2d');
    let cw = 0;
    let ch = 0;
    let mx = 0;
    let my = 0;
    let t = 0;
    function resizeCanvas() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cw = heroCanvas.clientWidth || 1000;
      ch = heroCanvas.clientHeight || 560;
      heroCanvas.width = Math.floor(cw * dpr);
      heroCanvas.height = Math.floor(ch * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas, { passive: true });
    window.addEventListener('mousemove', (e) => {
      mx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      my = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    }, { passive: true });

    function drawField() {
      t += 0.014;
      ctx.clearRect(0, 0, cw, ch);
      const isLight = root.getAttribute('data-theme') === 'light';
      const cols = 22;
      const rows = 10;
      const horizonY = ch * 0.28;
      const spreadX = cw * 1.18;
      const scrollShift = Math.min(1, window.scrollY / 600) * 24;

      for (let r = 1; r <= rows; r++) {
        const depth = r / rows;
        const yBase = horizonY + Math.pow(depth, 1.55) * (ch * 0.72) - scrollShift * depth;
        const alpha = (0.08 + depth * 0.24) * (isLight ? 0.85 : 1);
        ctx.fillStyle = isLight
          ? `rgba(37, 99, 235, ${alpha.toFixed(3)})`
          : `rgba(96, 165, 250, ${alpha.toFixed(3)})`;
        for (let c = 0; c <= cols; c++) {
          const nx = c / cols - 0.5;
          const wave = Math.sin(nx * 5 + t + r * 0.45) * 5 * depth;
          const x = cw * 0.5 + nx * spreadX * (0.35 + depth * 0.85) + mx * 18 * depth;
          const y = yBase + wave + my * 10 * depth;
          const rad = 0.9 + depth * 1.45;
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      requestAnimationFrame(drawField);
    }
    requestAnimationFrame(drawField);
  }

  // 3D Hero Stage + Scroll-Driven Showcase Unfold
  const stage3d = document.getElementById('stage-3d');
  const mediaStageEl = document.getElementById('media-stage');
  const progressEl = document.getElementById('scroll-progress');
  let hoverRx = 0;
  let hoverRy = 0;
  let pointerActive = false;

  if (stage3d && window.matchMedia('(pointer: fine)').matches && !reducedMotion) {
    stage3d.addEventListener('mousemove', (e) => {
      pointerActive = true;
      stage3d.style.animation = 'none';
      const r = stage3d.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      hoverRx = (0.5 - py) * 14;
      hoverRy = (px - 0.5) * 16;
      onFrame();
    });
    stage3d.addEventListener('mouseleave', () => {
      pointerActive = false;
      hoverRx = 0;
      hoverRy = 0;
      stage3d.style.animation = '';
      onFrame();
    });
  }

  let rafPending = false;
  function renderFrame() {
    rafPending = false;
    const sy = window.scrollY;
    if (progressEl) {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      progressEl.style.transform = `scaleX(${Math.min(1, Math.max(0, sy / max)).toFixed(4)})`;
    }
    if (reducedMotion) return;

    if (stage3d && (pointerActive || sy > 20)) {
      stage3d.style.animation = 'none';
      const prog = Math.min(1, Math.max(0, sy / 520));
      const rx = pointerActive ? hoverRx : 9 - prog * 14;
      const ry = pointerActive ? hoverRy : -4 + prog * 6;
      const sc = 1 - prog * 0.05;
      stage3d.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
    }

    if (mediaStageEl) {
      const rect = mediaStageEl.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const centerOffset = (rect.top + rect.height / 2 - vh / 2) / vh;
      const clamped = Math.max(-1, Math.min(1, centerOffset));
      const rx = clamped * 14;
      const ry = clamped * -4;
      const sc = 1 - Math.abs(clamped) * 0.06;
      mediaStageEl.style.transform = `perspective(1400px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
    }
  }

  function onFrame() {
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(renderFrame);
    }
  }
  window.addEventListener('scroll', onFrame, { passive: true });
  renderFrame();

  // Staggered Bento Motion + Section Scroll Reveal
  document.querySelectorAll('.matrix-2, .matrix-3').forEach((grid) => {
    grid.querySelectorAll('.cell').forEach((cell, idx) => {
      cell.style.transitionDelay = `${(idx % 6) * 80}ms`;
    });
  });

  const sections = document.querySelectorAll('.section');
  if ('IntersectionObserver' in window && !reducedMotion) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((ent) => {
        if (ent.isIntersecting) {
          ent.target.classList.add('in-view');
          io.unobserve(ent.target);
        }
      });
    }, { threshold: 0.08 });
    sections.forEach((sec) => {
      sec.classList.add('reveal');
      io.observe(sec);
    });
  }

  // FAQ accordion
  document.querySelectorAll('.faq-q').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.parentElement.classList.toggle('open');
    });
  });

  // Copy-to-clipboard buttons
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const text = btn.getAttribute('data-copy') || '';
    if (!text) return;
    const prev = btn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    } catch {
      btn.textContent = 'Select & Ctrl+C';
      setTimeout(() => { btn.textContent = prev; }, 1600);
    }
  });

  // Global Ctrl+K / Cmd+K SaaS Command Palette
  const CMD_ITEMS = [
    { label: 'Overview & 3D Hardware Stage', cat: 'Page', href: 'index.html' },
    { label: 'Direct Releases (Setup vs Portable)', cat: 'Download', href: 'downloads.html#download' },
    { label: 'All Releases Archive (v4.0.0 to v2.0.0)', cat: 'Download', href: 'downloads.html#releases' },
    { label: 'Transfer Time-Saved Calculator & Phone Sandbox', cat: 'Interactive', href: 'index.html#simulator' },
    { label: 'Exploded 3D Architecture Stack', cat: 'Architecture', href: 'index.html#architecture' },
    { label: 'Guide: 4-Step Workflow & Settings Reference', cat: 'Docs', href: 'guide.html#walkthrough' },
    { label: 'Troubleshooting & Firewall Quick-Fix Wizard', cat: 'Docs', href: 'guide.html#wizard' },
    { label: 'Creators: OBS Browser Dock & /live Slugs', cat: 'Creators', href: 'creators.html' },
    { label: 'Security: Threat Model & Guard Inspector', cat: 'Security', href: 'security.html#inspector' },
    { label: 'Docker / Unraid / Synology Self-Hosting', cat: 'Self-Host', href: 'downloads.html#docker' },
    { label: 'Donate & Support Free Open Source', cat: 'Support', href: 'donate.html' }
  ];

  const topActions = document.querySelector('.top-actions');
  if (topActions && !document.getElementById('btn-cmdk')) {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = 'btn-cmdk';
    trigger.className = 'btn-ghost cmdk-trigger';
    trigger.innerHTML = 'Jump <kbd class="hide-xs">Ctrl+K</kbd>';
    topActions.prepend(trigger);
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'cmdk-backdrop hidden';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Command palette');
  backdrop.innerHTML = `
    <div class="cmdk-modal">
      <input type="text" class="cmdk-input" id="cmdk-input" placeholder="Jump to downloads, settings, security guards, OBS..." autocomplete="off" />
      <div class="cmdk-list" id="cmdk-list"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const cmdInput = document.getElementById('cmdk-input');
  const cmdList = document.getElementById('cmdk-list');
  let activeIdx = 0;
  let filtered = CMD_ITEMS.slice();

  function renderCmdList() {
    cmdList.innerHTML = filtered.map((item, i) => `
      <button type="button" class="cmdk-item${i === activeIdx ? ' active' : ''}" data-href="${item.href}">
        <span>${item.label}</span>
        <span class="cmdk-cat">${item.cat}</span>
      </button>
    `).join('') || '<div class="cmdk-item"><span>No matching page or section</span></div>';
  }

  function openCmdk() {
    backdrop.classList.remove('hidden');
    cmdInput.value = '';
    filtered = CMD_ITEMS.slice();
    activeIdx = 0;
    renderCmdList();
    setTimeout(() => cmdInput.focus(), 10);
  }
  function closeCmdk() {
    backdrop.classList.add('hidden');
  }

  document.getElementById('btn-cmdk')?.addEventListener('click', openCmdk);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeCmdk();
    const btn = e.target.closest('.cmdk-item[data-href]');
    if (btn) {
      closeCmdk();
      window.location.href = btn.getAttribute('data-href');
    }
  });
  cmdInput.addEventListener('input', () => {
    const q = cmdInput.value.trim().toLowerCase();
    filtered = CMD_ITEMS.filter((i) => i.label.toLowerCase().includes(q) || i.cat.toLowerCase().includes(q));
    activeIdx = 0;
    renderCmdList();
  });
  cmdInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIdx = Math.min(Math.max(0, filtered.length - 1), activeIdx + 1);
      renderCmdList();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIdx = Math.max(0, activeIdx - 1);
      renderCmdList();
    } else if (e.key === 'Enter' && filtered[activeIdx]) {
      e.preventDefault();
      closeCmdk();
      window.location.href = filtered[activeIdx].href;
    } else if (e.key === 'Escape') {
      closeCmdk();
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (backdrop.classList.contains('hidden')) openCmdk();
      else closeCmdk();
    } else if (e.key === 'Escape' && !backdrop.classList.contains('hidden')) {
      closeCmdk();
    }
  });
})();
