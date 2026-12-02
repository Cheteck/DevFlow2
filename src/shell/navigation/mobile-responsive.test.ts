import { describe, it, expect } from 'vitest';
import { renderMobileDrawerPanel, renderMobileNavStyles } from './mobile.js';

describe('Mobile Drawer Responsive & Safe Area Handling', () => {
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

  it('renders mobile drawer panel with expected markup structure', () => {
    const html = renderMobileDrawerPanel({ groups: sampleGroups });
    expect(html).toContain('id="mobile-drawer"');
    expect(html).toContain('mx-nav-sheet');
    expect(html).toContain('mx-nav-scroll');
    expect(html).toContain('data-mx-submenu-toggle');
  });

  it('includes strict responsive rules, safe-area insets, and >=44px touch targets', () => {
    const css = renderMobileNavStyles('system');
    
    // 1. Check touch targets >= 44px
    expect(css).toContain('.mx-nav-hit { min-height:44px; min-width:44px; }');

    // 2. Check safe-area handling via env()
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('env(safe-area-inset-left');
    expect(css).toContain('env(safe-area-inset-right');

    // 3. Check overflow & scrolling properties for various viewports (320, 375, 414, 768px)
    expect(css).toContain('overflow-x:hidden');
    expect(css).toContain('overflow-y:auto');
    expect(css).toContain('overscroll-behavior:contain');
    expect(css).toContain('max-width:min(28rem, 100vw)');
    expect(css).toContain('max-height:min(85vh, 44rem)');
  });

  it('supports width bounds and flexibility across requested viewports (320px, 375px, 414px, 768px)', () => {
    // Verify that max-width is responsive (min(28rem, 100vw)) and box-sizing is border-box
    const css = renderMobileNavStyles('light');
    expect(css).toContain('box-sizing:border-box');
    expect(css).toContain('width:100%');
    expect(css).toContain('max-width:min(28rem, 100vw)');
  });
});
