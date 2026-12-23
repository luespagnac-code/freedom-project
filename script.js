const menuToggle = document.getElementById('menuToggle');
const siteNav = document.getElementById('siteNav');

if (menuToggle && siteNav) {
  menuToggle.addEventListener('click', () => {
    const isOpen = siteNav.classList.toggle('open');
    menuToggle.setAttribute('aria-expanded', String(isOpen));
  });

  siteNav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      siteNav.classList.remove('open');
      menuToggle.setAttribute('aria-expanded', 'false');
    });
  });
}

// Guarda cada mail en la planilla de Google mediante Apps Script
const MAILS_URL = 'https://script.google.com/macros/s/AKfycbxvGe6DNHGQP_mLT5AKatsu_zYloY0GZJDRxIEckcY-6mh_Bko93Y99PLhLBHpI0D401g/exec';
const recursosForm = document.getElementById('recursosForm');
const recursosNote = document.getElementById('recursosNote');

if (recursosForm && recursosNote) {
  recursosForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const boton = recursosForm.querySelector('button');
    boton.disabled = true;
    recursosNote.textContent = 'Enviando…';
    try {
      const res = await fetch(MAILS_URL, { method: 'POST', body: new URLSearchParams(new FormData(recursosForm)) });
      if ((await res.text()).trim() !== 'ok') throw new Error('respuesta inesperada');
      recursosForm.reset();
      recursosNote.textContent = '¡Listo! Te aviso apenas esté.';
    } catch (error) {
      recursosNote.textContent = 'No se pudo enviar. Probá de nuevo en un rato.';
    } finally {
      boton.disabled = false;
    }
  });
}

// Animaciones sutiles al hacer scroll
const revealSelectors = [
  '.hero > *',
  '.problema-content > *',
  '.dudas li',
  '.metodo > :not(.metodo-steps)',
  '.paso',
  '.sobre-foto',
  '.sobre-texto > *',
  '.servicios > *',
  '.recursos > *'
];

const revealTargets = document.querySelectorAll(revealSelectors.join(','));
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (!('IntersectionObserver' in window) || reduceMotion) {
  revealTargets.forEach((el) => el.classList.add('in'));
} else {
  revealTargets.forEach((el) => {
    el.classList.add('reveal');
    const siblings = [...el.parentElement.children];
    el.style.setProperty('--d', `${Math.min(siblings.indexOf(el), 5) * 0.09}s`);
  });

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });

  revealTargets.forEach((el) => observer.observe(el));
}
