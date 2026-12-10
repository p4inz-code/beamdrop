(function () {
  const root = document.documentElement;
  const themeBtn = document.getElementById('btn-theme');
  const savedTheme = localStorage.getItem('bd-guide-theme');
  const initialTheme = savedTheme || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');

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

  // 3D Hero Stage + Scroll-Driven Showcase Unfold
  const stage3d = document.getElementById('stage-3d');
  const mediaStageEl = document.getElementById('media-stage');
  const progressEl = document.getElementById('scroll-progress');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
      const rx = clamped * 16;
      const ry = clamped * -4;
      const sc = 1 - Math.abs(clamped) * 0.07;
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
})();
