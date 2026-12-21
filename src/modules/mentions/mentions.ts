/**
 * Mention Engine. Telegram user id is the primary identity.
 * The AI writes {{u:ID}}; we render only ids that belong to this group.
 * Unknown / ambiguous ids are rendered as plain text — never a wrong mention.
 */
export interface MemberRef {
  id: bigint;
  username: string | null;
  firstName: string;
  lastName?: string | null;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function displayName(m: MemberRef): string {
  return [m.firstName, m.lastName].filter(Boolean).join(" ");
}

/** Direct HTML mention for a known member (username preferred, id link otherwise). */
export function mentionHtml(m: MemberRef): string {
  return m.username ? `@${escapeHtml(m.username)}` : `<a href="tg://user?id=${m.id}">${escapeHtml(m.firstName)}</a>`;
}

/** Member list line used inside prompts. Same names get disambiguated by @username / id. */
export function membersForPrompt(members: MemberRef[]): string {
  const counts = new Map<string, number>();
  for (const m of members) counts.set(m.firstName.toLowerCase(), (counts.get(m.firstName.toLowerCase()) ?? 0) + 1);
  return members
    .map((m) => {
      const dup = (counts.get(m.firstName.toLowerCase()) ?? 0) > 1;
      return `- ID ${m.id}: ${displayName(m)}${m.username ? ` (@${m.username})` : ""}${dup ? " [DIQQAT: shu ismli boshqa a'zo ham bor]" : ""}`;
    })
    .join("\n");
}

/**
 * Convert AI text with {{u:ID}} placeholders into Telegram HTML.
 * Escapes everything else.
 */
export function renderMentions(text: string, members: MemberRef[]): { html: string; mentioned: bigint[] } {
  const byId = new Map(members.map((m) => [m.id.toString(), m]));
  const mentioned: bigint[] = [];
  const parts = text.split(/(\{\{u:-?\d+\}\})/g);
  const html = parts
    .map((p) => {
      const m = p.match(/^\{\{u:(-?\d+)\}\}$/);
      if (!m) return escapeHtml(p);
      const member = byId.get(m[1]);
      if (!member) return ""; // unknown id → drop silently, never guess
      mentioned.push(member.id);
      if (member.username) return `@${escapeHtml(member.username)}`;
      return `<a href="tg://user?id=${member.id}">${escapeHtml(member.firstName)}</a>`;
    })
    .join("")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { html, mentioned };
}

/**
 * Resolve who a free-text reference points at ("Ali", "@ali").
 * Returns a member only when the match is unambiguous.
 */
export function resolveReference(ref: string, members: MemberRef[]): MemberRef | null {
  const r = ref.replace(/^@/, "").toLowerCase().trim();
  if (!r) return null;
  const byUsername = members.filter((m) => m.username?.toLowerCase() === r);
  if (byUsername.length === 1) return byUsername[0];
  const byFirst = members.filter((m) => m.firstName.toLowerCase() === r || displayName(m).toLowerCase() === r);
  if (byFirst.length === 1) return byFirst[0];
  return null; // 0 or >1 matches → ambiguous
}

/** Replace raw @username / names the model may have written with placeholders when unambiguous. */
export function normalizeAiMentions(text: string, members: MemberRef[]): string {
  return text.replace(/@([A-Za-z0-9_]{4,32})/g, (full, u: string) => {
    const m = resolveReference(u, members);
    return m ? `{{u:${m.id}}}` : u; // unknown @handle → plain word (no ping)
  });
}
