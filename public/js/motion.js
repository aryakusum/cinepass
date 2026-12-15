const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function hasGsap() {
  return typeof window !== 'undefined' && Boolean(window.gsap) && !reducedMotion();
}

export const CineMotion = {
  initScrollReveals() {
    if (!hasGsap() || !window.ScrollTrigger) return;
    window.gsap.registerPlugin(window.ScrollTrigger);

    window.gsap.from('.catalog-header', {
      y: 16,
      opacity: 0,
      duration: 0.45,
      ease: 'power3.out',
      clearProps: 'transform',
      scrollTrigger: {
        trigger: '.catalog-header',
        start: 'top 92%',
        once: true
      }
    });

    window.gsap.from('.footer-inner', {
      y: 14,
      opacity: 0,
      duration: 0.45,
      ease: 'power2.out',
      clearProps: 'transform',
      scrollTrigger: {
        trigger: '.footer',
        start: 'top 95%',
        once: true
      }
    });
  },

  animateHero() {
    if (!hasGsap()) return;
    const gsap = window.gsap;

    gsap.killTweensOf(['#heroBackdrop', '.hero-meta-top', '#heroTitle', '.hero-synopsis', '.hero-actions']);

    gsap.fromTo(
      '#heroBackdrop',
      { scale: 1.06 },
      { scale: 1.0, duration: 1.1, ease: 'power2.out', clearProps: 'transform' }
    );

    gsap.fromTo(
      ['.hero-meta-top', '#heroTitle', '.hero-synopsis', '.hero-actions'],
      { y: 18, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: 0.55,
        stagger: 0.07,
        ease: 'power3.out',
        clearProps: 'transform'
      }
    );
  },

  animateCards(selector = '.movie-card') {
    if (!hasGsap()) return;
    const els = document.querySelectorAll(selector);
    if (!els.length) return;

    window.gsap.killTweensOf(els);
    window.gsap.fromTo(
      els,
      { y: 22, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: 0.45,
        stagger: 0.045,
        ease: 'power3.out',
        clearProps: 'transform'
      }
    );
  },

  animateModalOpen(backdropEl) {
    if (!hasGsap() || !backdropEl) return;
    const modal = backdropEl.querySelector('.modal');
    const gsap = window.gsap;
    const isMobile = window.innerWidth <= 768;

    gsap.killTweensOf([backdropEl, modal]);
    gsap.fromTo(backdropEl, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'power1.out' });

    if (modal) {
      gsap.fromTo(
        modal,
        isMobile ? { y: 48, opacity: 0 } : { y: 18, scale: 0.97, opacity: 0 },
        {
          y: 0,
          scale: 1,
          opacity: 1,
          duration: 0.34,
          ease: 'power3.out',
          clearProps: 'transform'
        }
      );
    }
  },

  animateTicketStub() {
    if (!hasGsap()) return;
    const gsap = window.gsap;
    gsap.fromTo(
      '.ticket-stub > *',
      { y: 12, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.4, stagger: 0.05, ease: 'power3.out', clearProps: 'transform' }
    );
    gsap.fromTo(
      '#stubQrWrap',
      { scale: 0.8, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.5, delay: 0.15, ease: 'back.out(1.4)', clearProps: 'transform' }
    );
  },

  animateTabPanel(panelEl) {
    if (!hasGsap() || !panelEl) return;
    window.gsap.fromTo(
      panelEl,
      { y: 10, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out', clearProps: 'transform' }
    );
  }
};

if (typeof window !== 'undefined') {
  window.CineMotion = CineMotion;
}
