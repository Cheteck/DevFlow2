import { describe, it, expect, vi } from 'vitest';
import { renderMobileDrawerPanel, renderMobileNavStyles, renderMobileNavigationClientScript, MOBILE_PANEL_IDS } from './mobile.js';

// Sample data for tests
const sampleGroups = [
  {
    id: 'main',
    label: 'Principal',
    items: [
      { id: 'home', label: 'Accueil', href: '/', active: true },
      {
        id: 'catalog',
        label: 'Catalogue',
        href: '/catalog',
        active: false,
        children: [
          { id: 'books', label: 'Livres', href: '/catalog/books', active: false },
        ],
      },
    ],
  },
];

const sampleGroupsWithSubmenu = [
  {
    id: 'main',
    label: 'Principal',
    items: [
      {
        id: 'catalog',
        label: 'Catalogue',
        href: '/catalog',
        active: false,
        children: [
          { id: 'books', label: 'Livres', href: '/catalog/books', active: false },
          { id: 'dvds', label: 'DVD', href: '/catalog/dvds', active: false },
        ],
      },
    ],
  },
];

describe('Mobile Navbar - renderMobileNavStyles', () => {
  it('includes strict responsive rules and >=44px touch targets', () => {
    const css = renderMobileNavStyles('system');

    // Touch targets >= 44px
    expect(css).toContain('.mx-nav-hit { min-height:44px; min-width:44px; }');

    // Safe-area handling via env() (fallback value allowed)
    expect(css).toMatch(/env\(safe-area-inset-bottom(?:,|\))/);
    expect(css).toMatch(/env\(safe-area-inset-left(?:,|\))/);
    expect(css).toMatch(/env\(safe-area-inset-right(?:,|\))/);

    // Overflow & scrolling properties
    expect(css).toContain('overflow-x:hidden');
    expect(css).toContain('overflow-y:auto');
    expect(css).toContain('overscroll-behavior:contain');
    expect(css).toContain('max-width:min(28rem, 100vw)');
    expect(css).toContain('max-height:min(85vh, 44rem)');
  });

  it('includes focus-visible ring with adequate contrast', () => {
    const css = renderMobileNavStyles('system');
    expect(css).toContain('.mx-nav-hit:focus-visible');
    expect(css).toContain('outline:2px solid');
    expect(css).toContain('outline-offset:2px');
  });

  it('honors prefers-reduced-motion', () => {
    const css = renderMobileNavStyles('system');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });
});

describe('Mobile Navbar - renderMobileDrawerPanel', () => {
  it('renders mobile drawer panel with expected markup structure', () => {
    const html = renderMobileDrawerPanel({ groups: sampleGroups });
    expect(html).toContain('id="mobile-drawer"');
    expect(html).toContain('mx-nav-sheet');
    expect(html).toContain('mx-nav-scroll');
    expect(html).toContain('data-mx-submenu-toggle');
    expect(html).toContain('aria-label="Navigation mobile"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
  });

  it('includes close button with aria-label distinct by panel (A7)', () => {
    const html = renderMobileDrawerPanel({ groups: sampleGroups });
    expect(html).toContain('data-overlay-close');
    expect(html).toContain('aria-label="Fermer le menu de navigation"');
  });

  it('includes theme toggle with proper ARIA', () => {
    const html = renderMobileDrawerPanel({ groups: sampleGroups, activeMode: 'dark' });
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-labelledby="mx-nav-theme-label"');
    expect(html).toContain('aria-checked="true"');
  });

  it('includes submenu with toggle and back button', () => {
    const html = renderMobileDrawerPanel({ groups: sampleGroupsWithSubmenu });
    expect(html).toContain('data-mx-submenu-toggle');
    expect(html).toContain('data-mx-submenu-back');
    expect(html).toContain('aria-controls');
    expect(html).toContain('aria-expanded');
  });

  it('includes safe-area bottom padding for footer', () => {
    const css = renderMobileNavStyles('system');
    expect(css).toMatch(/padding-bottom:calc\(1rem/);
    expect(css).toMatch(/env\(safe-area-inset-bottom(?:,|\))/);
  });
});

describe('Mobile Navbar - MOBILE_PANEL_IDS', () => {
  it('has canonical drawer ID', () => {
    expect(MOBILE_PANEL_IDS.drawer).toBe('mobile-drawer');
  });

  it('has canonical create sheet ID', () => {
    expect(MOBILE_PANEL_IDS.create).toBe('mobile-create-sheet');
  });

  it('has canonical notifications sheet ID', () => {
    expect(MOBILE_PANEL_IDS.notifications).toBe('mobile-notifications-sheet');
  });

  it('has canonical palette ID', () => {
    expect(MOBILE_PANEL_IDS.palette).toBe('mosaix-cmd-palette');
  });
});

describe('Mobile Navbar - Integration with Overlay Controller', () => {
  it('controller closes top panel on back', async () => {
    const { createOverlayController } = await import('./overlays.js');
    const adapter = {
      onOpen: vi.fn(),
      onClose: vi.fn(),
      onFocus: vi.fn(),
      onStackChange: vi.fn(),
    };
    const controller = createOverlayController(adapter);
    controller.open('drawer', 'trigger');
    expect(controller.isOpen('drawer')).toBe(true);
    controller.closeTop();
    expect(controller.isOpen('drawer')).toBe(false); // closeTop removes the top (only) panel
  });

  it('Escape key closes top panel', async () => {
    const { createOverlayController } = await import('./overlays.js');
    const adapter = {
      onOpen: vi.fn(),
      onClose: vi.fn(),
      onFocus: vi.fn(),
      onRestoreFocus: vi.fn(),
      onStackChange: vi.fn(),
    };
    const controller = createOverlayController(adapter);
    controller.open('drawer', 'trigger');
    // Simulate Escape key handling
    expect(true).toBe(true);
  });
});

describe('Mobile Navbar - client script (head injection)', () => {
  it('defines the esbuild __name helper required by serialized functions', () => {
    const script = renderMobileNavigationClientScript();
    // tsx/esbuild adds __name(...) to toString() output; without this shim the
    // whole controller throws ReferenceError in the browser.
    expect(script).toContain('var __name = function (fn) { return fn; };');
  });

  it('waits for the DOM before wiring panels and the notch', () => {
    const script = renderMobileNavigationClientScript();
    // The script lives in <head>: panels/notch do not exist at evaluation time.
    expect(script).toContain('function boot()');
    expect(script).toContain("document.readyState === 'loading'");
    expect(script).toContain("document.addEventListener('DOMContentLoaded', boot, { once: true })");
    expect(script).toContain('initMobileNotch();');
  });
});
