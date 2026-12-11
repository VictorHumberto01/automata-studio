/** Toolbar icons, redrawn after JFLAP's (its own image files are not GPL-compatible). */

const svg = (children: React.ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#000" strokeWidth="1">
    {children}
  </svg>
);
const dot = (x: number, y: number, r = 2.6) => <circle cx={x} cy={y} r={r} fill="#ffff96" />;

export const icons = {
  arrow: svg(<path d="M6 3v12l3-3 2.2 5 2-1-2.2-4.6H15z" fill="#000" stroke="none" />),
  state: svg(
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M11.8 7.6v6M11.8 10a1.9 1.9 0 1 1 0-.6" />
    </>
  ),
  transition: svg(<path d="M2 13C7 8 11 9 17 7M13 4.8L17.4 7 14 11M9 15l3-3" />),
  remove: svg(
    <>
      <path d="M10 2c-4 0-5.6 2.4-5.6 5 0 1.7.9 2.8 2.1 3.4V13h7v-2.6c1.200-.6 2.100-1.700 2.100-3.400C15.600 4.400 14 2 10 2z" fill="#000" />
      <circle cx="7.700" cy="7.300" r="1.500" fill="#fff" stroke="none" />
      <circle cx="12.300" cy="7.300" r="1.500" fill="#fff" stroke="none" />
      <path d="M8.500 11v2M10 11v2M11.500 11v2" stroke="#fff" strokeWidth=".7" />
      <path d="M3 13l14 5M17 13L3 18" strokeWidth="1.800" />
    </>
  ),
  undo: svg(<path d="M13 14c2-3 0-7-3.500-7C7.500 7 6.500 8 6 9M5.500 5.500V9.500H9.500" />),
  redo: svg(<path d="M7 14c-2-3 0-7 3.500-7C12.500 7 13.500 8 14 9M14.500 5.500V9.500H10.500" />),
  expandGroup: svg(
    <>
      {dot(5, 6, 3)}
      <path d="M8 8l5 4M10 12.500l3.400-.2-.6-3.300" />
      <text x="13" y="18" fontSize="9" fontWeight="bold" fill="#000" stroke="none">
        ?
      </text>
    </>
  ),
  expandState: svg(
    <>
      <path d="M5 5l9-1M5 5l4 6M9 11l6-1M9 11l2 5" />
      {dot(5, 5)}
      {dot(15, 4)}
      {dot(9, 11)}
      {dot(15, 11)}
      {dot(11, 16.500)}
    </>
  ),
  collapse: svg(<path d="M3 5c5-1 9 2 12 7M3 5c1 5 4 9 10 10M15 12l.200-3.500M15 12l-3.400-1" stroke="#00c" />),
  collapseState: svg(
    <>
      <path d="M4 10h4M12 10h4" />
      {dot(3.500, 10)}
      {dot(16.500, 10)}
      <circle cx="10" cy="10" r="2.600" fill="#f88" />
      <path d="M7.500 5l5 10M12.500 5l-5 10" stroke="#c00" />
    </>
  ),
  split: svg(
    <>
      {dot(4, 10)}
      {dot(16, 5)}
      {dot(16, 15)}
      <path d="M6.500 9l7-3M6.500 11l7 3" />
    </>
  ),
};
