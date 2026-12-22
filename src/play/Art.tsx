/** Tile pictures, drawn as tiny inline SVGs so the menu needs no image requests. */
export function Art({ id }: { id: string }) {
  if (id === "uno")
    return (
      <svg className="art" viewBox="0 0 150 110" aria-hidden>
        {[["#1f6fd1", -24, 28], ["#1e9e55", -8, 14], ["#f2b705", 8, 14], ["#fff", 24, 28]].map(([c, a, y], i) => (
          <g key={i} transform={`translate(${22 + i * 21} ${y}) rotate(${a} 26 90)`}>
            <rect width="52" height="78" rx="9" fill={c as string} stroke="#7d1020" strokeWidth="2.5" />
            {i === 3 && <text x="26" y="52" textAnchor="middle" fontSize="34" fontWeight="900" fill="#c8202f">+4</text>}
          </g>
        ))}
      </svg>
    );
  if (id === "mafia")
    return (
      <svg className="art" viewBox="0 0 100 90" aria-hidden>
        <path d="M50 90c-22 0-36-8-40-20 8-4 18-7 24-8h32c6 1 16 4 24 8-4 12-18 20-40 20z" fill="#0c0e24" />
        <ellipse cx="50" cy="48" rx="17" ry="20" fill="#e9b48c" />
        <path d="M32 44h36v6l-14 3-4-3-4 3-14-3z" fill="#0c0e24" />
        <path d="M14 36c10-5 20-6 36-6s26 1 36 6c-6 5-20 7-36 7s-30-2-36-7z" fill="#30356e" />
        <path d="M31 32c1-16 5-24 10-24 4 0 6 3 9 3s5-3 9-3c5 0 9 8 10 24-10 3-28 3-38 0z" fill="#30356e" />
        <path d="M31 31c10 3 28 3 38 0l-.6-6c-10 2.600-27 2.600-36.800 0z" fill="#d7263d" />
      </svg>
    );
  if (id === "checkers")
    return (
      <svg className="art" viewBox="0 0 100 90" aria-hidden>
        {[0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={12 + c * 22} y={4 + r * 22} width="22" height="22" fill={(r + c) % 2 ? "#1c4634" : "#e9e2cf"} />))}
        {[[45, 15, "#1b1d1f"], [89, 15, "#1b1d1f"], [23, 81, "#fff"], [67, 37, "#fff"]].map(([x, y, f], i) => (
          <g key={i}><circle cx={x as number} cy={y as number} r="9" fill={f as string} /><circle cx={x as number} cy={y as number} r="5" fill="none" stroke="#8a8f94" strokeWidth="1.500" /></g>
        ))}
      </svg>
    );
  if (id === "jump")
    return (
      <svg className="art" viewBox="0 0 100 90" aria-hidden>
        <path d="M6 62l22-12 22 12-22 12z" fill="#fff" /><path d="M6 62v28h22V74z" fill="#d9d3ff" /><path d="M50 62v28H28V74z" fill="#b8aef5" />
        <path d="M56 34l19-10 19 10-19 10z" fill="#ffd873" /><path d="M56 34v56h19V44z" fill="#f0b93a" /><path d="M94 34v56H75V44z" fill="#d79a1d" />
        <path d="M28 52c2-32 34-44 45-26" fill="none" stroke="#fff" strokeWidth="2.500" strokeDasharray="1 6" strokeLinecap="round" />
        <path d="M23 62c0-8 2-16 5-16s5 8 5 16c-2 2-8 2-10 0z" fill="#2b2350" /><circle cx="28" cy="42" r="6" fill="#2b2350" />
      </svg>
    );
  return (
    <svg className="art" viewBox="0 0 100 90" aria-hidden>
      <path d="M28 22h44l22 68H6z" fill="#134f7c" /><path d="M50 22v68M22 41h56" stroke="#fff" strokeWidth="2" opacity=".7" />
      <g transform="rotate(28 70 58)"><rect x="66" y="68" width="8" height="20" rx="3" fill="#e2b07a" /><circle cx="70" cy="54" r="17" fill="#e23b3b" /></g>
      <circle cx="38" cy="50" r="6" fill="#fff" />
    </svg>
  );
}
