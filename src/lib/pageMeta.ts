/**
 * The title, description and address search engines and link previews read for each public
 * page of the shop.
 *
 * The build (vite.config.ts) writes a copy of index.html per page with these tags in it, so a
 * crawler or a WhatsApp preview sees the right page without running any JavaScript, and the app
 * (usePageMeta) keeps them in step as a visitor moves between pages.
 */

export const SITE_ORIGIN = 'https://www.abumarketplace.shop';

export type PublicPage = 'marketplace' | 'services' | 'stores' | 'property' | 'credits' | 'privacy' | 'delete-account';

export interface PageMeta {
  /** The page's own address; other addresses that open it point here as canonical. */
  path: string;
  /** Other addresses that open the same page. */
  aliases: string[];
  title: string;
  description: string;
}

export const PAGE_META: Record<PublicPage, PageMeta> = {
  marketplace: {
    path: '/',
    aliases: ['/marketplace'],
    title: 'ABU Marketplace | Buy, sell and hire in Sierra Leone',
    description:
      'ABU Marketplace is launching soon in Sierra Leone: shop reviewed stores, sell your own items, hire artisans and pay when your order is delivered. West Africa coming soon.',
  },
  services: {
    path: '/services',
    aliases: ['/artisans'],
    title: 'Hire artisans and technicians in Sierra Leone | ABU Marketplace',
    description:
      'Find solar installers, electricians, AC mechanics, plumbers and auto technicians near you, with their rates in Leones. ABU Marketplace is launching soon in Sierra Leone.',
  },
  stores: {
    path: '/stores',
    aliases: ['/showrooms'],
    title: 'Stores on ABU Marketplace | Sierra Leone',
    description:
      'Browse the stores ABU has reviewed: electronics, solar, home and fashion shops in Sierra Leone, each with its own catalog. ABU Marketplace is launching soon.',
  },
  property: {
    path: '/property',
    aliases: ['/properties', '/real-estate', '/vehicles', '/land', '/stays'],
    title: 'Property, land and vehicles in Sierra Leone | ABU Marketplace',
    description:
      'Homes, land, short stays and vehicles for sale or rent in Sierra Leone, with prices in Leones and the owner or agent named. ABU Marketplace is launching soon.',
  },
  credits: {
    path: '/credits',
    aliases: ['/photography-credits'],
    title: 'Photography credits | ABU Marketplace',
    description: 'The photographers and licences behind the pictures on ABU Marketplace.',
  },
  // The app store listings link to these two addresses: keep them working.
  privacy: {
    path: '/privacy',
    aliases: ['/privacy-policy'],
    title: 'Privacy policy | ABU Marketplace',
    description:
      'What ABU Marketplace collects when you shop, sell or hire, who can see it, and how to delete your account.',
  },
  'delete-account': {
    path: '/delete-account',
    aliases: [],
    title: 'Delete your account | ABU Marketplace',
    description:
      'How to delete your ABU Marketplace account on the website or in the app, what is deleted, and what the stores that sold to you keep.',
  },
};

/** Sign-in, account and admin screens: never listed by search engines. */
export const PRIVATE_PATHS = [
  '/admin',
  '/cms',
  '/login',
  '/register',
  '/auth',
  '/account',
  '/signin',
  '/signup',
  '/sso-callback',
];

export const isPrivatePath = (path: string) =>
  PRIVATE_PATHS.includes(path.replace(/\/+$/, '').toLowerCase());

export const pageUrl = (path: string) => `${SITE_ORIGIN}${path === '/' ? '/' : path}`;
