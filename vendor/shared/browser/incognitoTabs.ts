/** Search within the current window, preferring the left tab when distances are equal. */
export function nearestRegularTab<T extends { id: string; incognito?: boolean }>(tabs: readonly T[], id: string) {
  const index = tabs.findIndex(tab => tab.id === id);
  if (index < 0) return undefined;
  for (let distance = 1; distance < tabs.length; distance++) {
    const left = tabs[index - distance], right = tabs[index + distance];
    if (left && !left.incognito) return left;
    if (right && !right.incognito) return right;
  }
}
