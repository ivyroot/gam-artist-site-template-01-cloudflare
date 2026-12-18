export const artistPages = [
  { path: '', label: 'Inventory' },
  { path: '/new-art', label: 'New Art' },
  { path: '/promo-photos', label: 'Promo Photos' },
  { path: '/website', label: 'Website' },
  { path: '/account', label: 'Account' },
] as const;

export function artistPage(path: string, root: string) {
  if (path !== root && !path.startsWith(root + '/')) return;
  const suffix = path.slice(root.length);
  if (suffix === '/new-art/collection') return artistPages[1];
  if (/^\/edit\/(listing|collection)\/\d+$/.test(suffix)) return artistPages[0];
  return artistPages.find((page) => page.path === suffix);
}
