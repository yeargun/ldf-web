export const site = {
  name: 'Lean Document Format',
  shortName: 'LDF',
  url: 'https://leandocumentformat.org',
  description:
    'Lean Document Format (LDF) is the most compact web-native document format we know how to build.',
  socialImage: '/assets/og-image.svg',
  githubUrl: 'https://github.com/yeargun/ldf-web'
};

export const routes = ['/', '/about-us/', '/contribute/', '/pdf-is-bad/'];
export const blogRoutes = ['/blog/', '/blog/eddocu-uses-ldf/'];

export const primaryNav = [
  { href: '/#why', label: 'Why' },
  { href: '/#capabilities', label: 'Capabilities' },
  { href: '/#format', label: 'Format' },
  { href: '/blog/', label: 'Blog' },
  { href: '/contribute/', label: 'Contribute' },
  { href: '/about-us/', label: 'Team' },
  { href: site.githubUrl, label: 'GitHub', external: true }
];
