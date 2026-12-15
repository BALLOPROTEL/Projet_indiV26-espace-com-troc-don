import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SiteIcon, type IconName } from './site-icon';

describe('shared accessible decorative icons', () => {
  const names: IconName[] = ['cart','orders','heart','message','bell','account','chevron',
    'shield','sign-out','home','store','exchange','plus','book','film','game','gift','package','image','moon','check'];
  it.each(names)('renders %s as a scalable decorative SVG', name => {
    const html = renderToStaticMarkup(<SiteIcon name={name} />);
    expect(html).toContain('<svg');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('focusable="false"');
    expect(html).toContain('viewBox="0 0 24 24"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).toMatch(/<(?:path|rect|circle)\b/);
  });
});
