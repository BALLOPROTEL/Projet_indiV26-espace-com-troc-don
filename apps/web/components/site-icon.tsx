import type { ReactNode } from 'react';

export type IconName =
  | 'cart'
  | 'orders'
  | 'heart'
  | 'message'
  | 'bell'
  | 'account'
  | 'chevron'
  | 'shield'
  | 'sign-out'
  | 'home' | 'store' | 'exchange' | 'plus' | 'book' | 'film' | 'game' | 'gift' | 'package' | 'image' | 'moon' | 'check';

export function SiteIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v11H3Z"/><path d="M9 21v-8h6v8"/></>,
    store: <><path d="M3 9 5 4h14l2 5M3 9v3a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V9H3ZM5 15v6h14v-6"/></>,
    exchange: <path d="M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4"/>,
    plus: <path d="M12 5v14M5 12h14"/>,
    book: <><path d="M12 6C8 3 5 4 3 4v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-2 0-5-1-9 2Zm0 0v14"/></>,
    film: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/></>,
    game: <><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="7.5" cy="7.5" r=".8"/><circle cx="12" cy="12" r=".8"/><circle cx="16.5" cy="16.5" r=".8"/></>,
    gift: <><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8C4 8 5 1 9 4l3 4Zm0 0c8 0 7-7 3-4l-3 4Z"/></>,
    package: <><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10M7.5 5l9 4"/></>,
    image: <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="2"/><path d="m3 18 5-5 4 4 4-6 5 7"/></>,
    moon: <path d="M20 15a9 9 0 1 1-11-11 8 8 0 0 0 11 11Z"/>,
    check: <path d="m5 12 4 4L19 6"/>,
    cart: <><circle cx="9" cy="20" r="1" /><circle cx="18" cy="20" r="1" /><path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L20 8H7" /></>,
    orders: <><path d="M5 5h14v16l-3-2-4 2-4-2-3 2V5Z" /><path d="M8 9h8M8 13h8" /></>,
    heart: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.5-7 10-7 10Z" />,
    message: <><path d="M4 5h16v11H8l-4 4V5Z" /><path d="M8 9h8M8 12h5" /></>,
    bell: <><path d="M6 16h12l-1.5-2V10a4.5 4.5 0 0 0-9 0v4L6 16Z" /><path d="M10 19h4" /></>,
    account: <><circle cx="12" cy="8" r="3.5" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0" /></>,
    chevron: <path d="m7 10 5 5 5-5" />,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></>,
    'sign-out': <><path d="m10 17 5-5-5-5m5 5H3" /><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" /></>,
  };

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

