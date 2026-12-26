// Shared BeamDrop-Grade Suite Shell Navigation & Theme Controller
(function initBeamSuiteShell(global) {
  function initShell({ defaultView = 'main', storageKey = 'beam-suite-theme' } = {}) {
    const savedTheme = localStorage.getItem(storageKey) || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme === 'light' ? 'light' : 'dark');

    const themeBtn = document.getElementById('btn-shell-theme');
    const updateThemeLabel = () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'dark';
      const lbl = document.getElementById('shell-theme-label');
      if (lbl) lbl.textContent = cur === 'dark' ? 'Light Mode' : 'Dark Mode';
    };
    updateThemeLabel();
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = cur === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem(storageKey, next);
        updateThemeLabel();
      });
    }

    const navBtns = Array.from(document.querySelectorAll('.nav-item[data-view]'));
    const panes = Array.from(document.querySelectorAll('.view-pane[data-pane]'));
    function switchView(viewId) {
      navBtns.forEach((b) => b.classList.toggle('active', b.dataset.view === viewId));
      panes.forEach((p) => p.classList.toggle('active', p.dataset.pane === viewId));
    }
    navBtns.forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    if (defaultView) switchView(defaultView);
    return { switchView };
  }

  global.BeamSuiteShell = { initShell };
})(typeof window !== 'undefined' ? window : globalThis);
