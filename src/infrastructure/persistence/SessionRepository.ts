import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import LZString from 'lz-string';
import type { PixReceiverRule } from '../../domain/pix/PixReceiver';
import type { ItemAllocationMode } from '../../domain/receipt/ReceiptItem';
import {
  ResenhaSession,
  type ResenhaSessionSnapshot,
  type SplitMode,
} from '../../domain/session/ResenhaSession';
import type { SettlementReport } from '../../domain/session/SettlementCalculator';

export interface ISessionRepository {
  load(): ResenhaSession | null;
  save(session: ResenhaSession): void;
  clear(): void;
}

const STORAGE_KEY = 'resenha_split_session_v1';
const HISTORY_KEY = 'resenha_split_history_v1';

const UNITS = ['UN', 'KG', 'CX', 'L', 'PCT'] as const;
const RULES: PixReceiverRule[] = [
  'by_paid_receipts',
  'equal_share',
  'percentage',
  'fixed_amount',
];

// Shared Brazilian supermarket dictionary (\x01..\x1e) applied before Deflate
const RECEIPT_DICT = [
  'Cerveja Lata ',
  'Carne Bovina ',
  'Atakarejo',
  'Stella Artois 350ml',
  'Heineken Z Alcoólico 350ml',
  'Pãozinho 300g Bag Trad',
  'Beb M ',
  'Refri Pet ',
  'Coquetel ',
  'Energético ',
  'Ilhéus',
  'gmail.com',
  '350ml',
  '275ml',
  '900ml',
  'Maratá 1L ',
  '2L',
  ' kg',
  'Picanha',
  'Contra Filé',
  'Alcatra',
  'Carvão',
  'Linguiça ',
  'Amendoim ',
  'Smirnoff Ice LN ',
  'Schweppes ',
  'Guaraná',
] as const;

// 27 single-byte UTF-8 control tokens avoiding 0, 1 (\x01), 9 (\t), 10 (\n), 13 (\r)
const DICT_TOKENS = [
  2, 3, 4, 5, 6, 7, 8, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
].map((c) => String.fromCharCode(c));

const DICT_PREFIX = '\x01D3\n';

function applyReceiptDictionary(text: string): string {
  let out = text;
  RECEIPT_DICT.forEach((phrase, idx) => {
    out = out.split(phrase).join(DICT_TOKENS[idx]);
  });
  return `${DICT_PREFIX}${out}`;
}

function restoreReceiptDictionary(text: string): string {
  if (!text.startsWith(DICT_PREFIX)) {
    return text;
  }
  let out = text.slice(DICT_PREFIX.length);
  RECEIPT_DICT.forEach((phrase, idx) => {
    out = out.split(DICT_TOKENS[idx]).join(phrase);
  });
  return out;
}

function createLeanSnapshot(session: ResenhaSession): ResenhaSessionSnapshot {
  const snapshot = session.toSnapshot();
  return {
    ...snapshot,
    receipts: snapshot.receipts.map((r) => ({
      ...r,
      thumbnailDataUrl: undefined,
      rawOcrText: undefined,
    })),
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(safe: string): Uint8Array {
  const std = safe.replace(/-/g, '+').replace(/_/g, '/');
  const pad = std.length % 4 === 0 ? '' : '='.repeat(4 - (std.length % 4));
  const binary = atob(`${std}${pad}`);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function escField(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/\|/g, '\\p').replace(/\n/g, '\\n').replace(/\t/g, ' ');
}

function unescField(raw: string): string {
  return raw.replace(/\\n/g, '\n').replace(/\\p/g, '|').replace(/\\\\/g, '\\');
}

function encodeClaimsSpec(
  claims: Record<string, number>,
  partIndex: Map<string, number>,
  totalParticipants: number,
): string {
  const entries = Object.entries(claims)
    .map(([pid, w]) => [partIndex.get(pid), w] as const)
    .filter((pair): pair is [number, number] => pair[0] !== undefined && pair[1] > 0);

  if (entries.length === 0) return '';

  const allEqualOne = entries.every(([, w]) => w === 1);
  if (allEqualOne && totalParticipants <= 30) {
    if (entries.length === totalParticipants) return '*';
    let mask = 0;
    for (const [idx] of entries) {
      mask |= 1 << idx;
    }
    return `m${mask.toString(36)}`;
  }

  return entries.map(([idx, w]) => `${idx}:${w}`).join(',');
}

function decodeClaimsSpec(
  spec: string,
  participants: Array<{ id: string }>,
): Record<string, number> {
  const claims: Record<string, number> = {};
  if (!spec) return claims;

  if (spec === '*') {
    for (const p of participants) {
      claims[p.id] = 1;
    }
    return claims;
  }

  if (spec.startsWith('m')) {
    const mask = Number.parseInt(spec.slice(1), 36);
    if (Number.isFinite(mask)) {
      participants.forEach((p, idx) => {
        if ((mask & (1 << idx)) !== 0) {
          claims[p.id] = 1;
        }
      });
    }
    return claims;
  }

  for (const pair of spec.split(',')) {
    const [idxStr, wStr] = pair.split(':');
    const idx = Number.parseInt(idxStr, 10);
    const w = Number.parseFloat(wStr);
    const pid = participants[idx]?.id;
    if (pid && Number.isFinite(w) && w > 0) {
      claims[pid] = w;
    }
  }
  return claims;
}

/**
 * Serializes session into a minimal TSV-like stream with omitted defaults, bitmask claims,
 * and shared Portuguese receipt dictionary, then compresses via RFC1951 Deflate (level 9) + Base64url.
 */
function encodeCompactDeflate(session: ResenhaSession): string {
  const snap = session.toSnapshot();
  const partIndex = new Map<string, number>();
  snap.participants.forEach((p, idx) => partIndex.set(p.id, idx));

  const partList = snap.participants.map((p) => escField(p.name)).join('~');
  const rxList = snap.pixReceivers
    .map((rx) => {
      const linkedIdx = rx.linkedParticipantId ? (partIndex.get(rx.linkedParticipantId) ?? -1) : -1;
      const ruleIdx = Math.max(0, RULES.indexOf(rx.rule));
      const ruleVal =
        rx.rule === 'fixed_amount' ? (rx.fixedAmountCents ?? 0) : (rx.percentage ?? 100);
      return [
        escField(rx.name),
        escField(rx.pixKeyRaw),
        rx.city === 'Brasil' ? '' : escField(rx.city),
        linkedIdx >= 0 ? linkedIdx.toString(36) : '',
        ruleIdx === 0 ? '' : String(ruleIdx),
        ruleIdx === 0 || (ruleIdx === 2 && ruleVal === 100) ? '' : ruleVal.toString(36),
      ].join('~');
    })
    .join(';');

  const lines: string[] = [
    [
      escField(snap.title),
      snap.mode === 'admin_assign' ? '1' : '',
      partList,
      rxList,
    ].join('\t'),
  ];

  for (const r of snap.receipts) {
    const paidIdx = r.paidByParticipantId ? (partIndex.get(r.paidByParticipantId) ?? -1) : -1;
    lines.push(
      `>${[
        escField(r.storeName),
        paidIdx >= 0 ? paidIdx.toString(36) : '',
        r.extraFeeCents ? r.extraFeeCents.toString(36) : '',
        r.discountCents ? r.discountCents.toString(36) : '',
      ].join('|')}`,
    );

    for (const it of r.items) {
      const unitIdx = UNITS.indexOf(it.unit as (typeof UNITS)[number]);
      const unitToken = unitIdx === 0 ? '' : unitIdx > 0 ? String(unitIdx) : escField(it.unit);
      const modeFlag = it.isCommon ? '2' : it.allocationMode === 'by_quantity' ? '1' : '';
      lines.push(
        [
          escField(it.description),
          it.quantity === 1 ? '' : String(it.quantity),
          unitToken,
          it.totalPriceCents.toString(36),
          modeFlag,
          encodeClaimsSpec(it.claims, partIndex, snap.participants.length),
        ].join('|'),
      );
    }
  }

  const dictEncoded = applyReceiptDictionary(lines.join('\n'));
  const deflated = deflateSync(strToU8(dictEncoded), { level: 9 });
  return bytesToBase64Url(deflated);
}

function decodeCompactDeflate(encoded: string): ResenhaSession | null {
  try {
    const inflated = strFromU8(inflateSync(base64UrlToBytes(encoded)));
    const raw = restoreReceiptDictionary(inflated);
    const lines = raw.split('\n');
    if (lines.length === 0) return null;

    const [titleRaw, modeFlag, partListRaw, rxListRaw] = lines[0].split('\t');
    const title = unescField(titleRaw || 'Resenha da Galera');
    const mode: SplitMode = modeFlag === '1' ? 'admin_assign' : 'self_select';

    const participants = (partListRaw ? partListRaw.split('~') : []).map((name, idx) => ({
      id: `p_${idx}`,
      name: unescField(name),
      colorIndex: idx,
    }));

    const pixReceivers = (rxListRaw ? rxListRaw.split(';') : [])
      .filter(Boolean)
      .map((entry, idx) => {
        const [name, key, city, linkedStr, ruleStr, valStr] = entry.split('~');
        const linkedIdx = linkedStr ? Number.parseInt(linkedStr, 36) : -1;
        const ruleIdx = ruleStr ? Number.parseInt(ruleStr, 10) : 0;
        const rule = RULES[ruleIdx] ?? 'by_paid_receipts';
        const val = valStr ? Number.parseInt(valStr, 36) : rule === 'fixed_amount' ? 0 : 100;
        return {
          id: `pix_${idx}`,
          name: unescField(name),
          pixKeyRaw: unescField(key),
          city: city ? unescField(city) : 'Brasil',
          linkedParticipantId: linkedIdx >= 0 ? participants[linkedIdx]?.id : undefined,
          rule,
          percentage: rule === 'percentage' ? val : 100,
          fixedAmountCents: rule === 'fixed_amount' ? val : 0,
        };
      });

    const receipts: ResenhaSessionSnapshot['receipts'] = [];
    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) continue;
      if (line.startsWith('>')) {
        const [storeRaw, paidStr, extraStr, discStr] = line.slice(1).split('|');
        const paidIdx = paidStr ? Number.parseInt(paidStr, 36) : -1;
        const storeName = unescField(storeRaw || 'Nota Fiscal');
        receipts.push({
          id: `rec_${receipts.length}`,
          title: storeName,
          storeName,
          declaredTotalCents: 0,
          extraFeeCents: extraStr ? Number.parseInt(extraStr, 36) : 0,
          discountCents: discStr ? Number.parseInt(discStr, 36) : 0,
          paidByParticipantId: paidIdx >= 0 ? participants[paidIdx]?.id : undefined,
          items: [],
        });
        continue;
      }

      const currentReceipt = receipts[receipts.length - 1];
      if (!currentReceipt) continue;
      const [descRaw, qtyStr, unitToken, cents36, allocFlag, claimsSpec] = line.split('|');
      const qty = qtyStr ? Number.parseFloat(qtyStr) : 1;
      const unit = !unitToken
        ? 'UN'
        : /^\d$/.test(unitToken)
          ? (UNITS[Number.parseInt(unitToken, 10)] ?? 'UN')
          : unescField(unitToken);
      const totalPriceCents = Number.parseInt(cents36, 36) || 0;
      const isCommon = allocFlag === '2';
      const allocationMode: ItemAllocationMode = allocFlag === '1' ? 'by_quantity' : 'by_consumers';

      currentReceipt.items.push({
        id: `${currentReceipt.id}_it_${currentReceipt.items.length}`,
        lineNumber: currentReceipt.items.length + 1,
        code: '',
        description: unescField(descRaw),
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
        unit,
        unitPriceCents: Math.round(totalPriceCents / (qty || 1)),
        totalPriceCents,
        isCommon,
        allocationMode,
        claims: decodeClaimsSpec(claimsSpec ?? '', participants),
      });
    }

    const snapshot: ResenhaSessionSnapshot = {
      version: 1,
      id: `resenha_${title.length}_${participants.length}_${receipts.length}`,
      title,
      mode,
      activeParticipantId: participants[0]?.id ?? null,
      participants,
      receipts,
      pixReceivers,
      updatedAt: new Date().toISOString(),
    };

    return ResenhaSession.fromSnapshot(snapshot);
  } catch {
    return null;
  }
}

function decodeLegacyLzPayload(encoded: string): ResenhaSession | null {
  try {
    const std = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const pad = std.length % 4 === 0 ? '' : '='.repeat(4 - (std.length % 4));
    const json = LZString.decompressFromBase64(`${std}${pad}`);
    if (!json) return null;
    const data = JSON.parse(json) as [
      string,
      number,
      string[],
      Array<[string, number, number, number, Array<[string, number, number | string, number, number, number[]]>]>,
      Array<[string, string, string, number, number, number]>,
    ];
    if (!Array.isArray(data) || data.length < 5) return null;

    const [title, modeIdx, participantNames, receiptsRaw, receiversRaw] = data;
    const participants = participantNames.map((name, idx) => ({
      id: `p_${idx}`,
      name,
      colorIndex: idx,
    }));
    const receipts = receiptsRaw.map((r, rIdx) => {
      const [storeName, paidIdx, extraFeeCents, discountCents, itemsRaw] = r;
      return {
        id: `rec_${rIdx}`,
        title: storeName,
        storeName,
        declaredTotalCents: 0,
        extraFeeCents,
        discountCents,
        paidByParticipantId: paidIdx >= 0 ? participants[paidIdx]?.id : undefined,
        items: itemsRaw.map((it, iIdx) => {
          const [desc, qty, unitRef, totalPriceCents, allocIdx, claimsArr] = it;
          const claims: Record<string, number> = {};
          for (let k = 0; k < claimsArr.length; k += 2) {
            const pid = participants[claimsArr[k]]?.id;
            if (pid) claims[pid] = claimsArr[k + 1];
          }
          return {
            id: `rec_${rIdx}_it_${iIdx}`,
            lineNumber: iIdx + 1,
            code: '',
            description: desc,
            quantity: qty,
            unit: typeof unitRef === 'number' ? (UNITS[unitRef] ?? 'UN') : unitRef,
            unitPriceCents: Math.round(totalPriceCents / (qty || 1)),
            totalPriceCents,
            allocationMode: (allocIdx === 1 ? 'by_quantity' : 'by_consumers') as ItemAllocationMode,
            claims,
          };
        }),
      };
    });
    const pixReceivers = receiversRaw.map((rx, idx) => {
      const [name, pixKeyRaw, city, linkedIdx, ruleIdx, ruleVal] = rx;
      const rule = RULES[ruleIdx] ?? 'by_paid_receipts';
      return {
        id: `pix_${idx}`,
        name,
        pixKeyRaw,
        city,
        linkedParticipantId: linkedIdx >= 0 ? participants[linkedIdx]?.id : undefined,
        rule,
        percentage: rule === 'percentage' ? ruleVal : 100,
        fixedAmountCents: rule === 'fixed_amount' ? ruleVal : 0,
      };
    });

    return ResenhaSession.fromSnapshot({
      version: 1,
      id: `resenha_${title.length}_${participants.length}_${receipts.length}`,
      title,
      mode: modeIdx === 1 ? 'admin_assign' : 'self_select',
      activeParticipantId: participants[0]?.id ?? null,
      participants,
      receipts,
      pixReceivers,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    return null;
  }
}

export function getSessionShortCode(sessionId: string): string {
  const clean = sessionId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = clean.slice(-4).padStart(4, '0');
  return `RES-${suffix}`;
}

export class LocalStorageSessionRepository implements ISessionRepository {
  load(): ResenhaSession | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ResenhaSessionSnapshot;
      if (parsed?.version !== 1) return null;
      return ResenhaSession.fromSnapshot(parsed);
    } catch {
      return null;
    }
  }

  save(session: ResenhaSession): void {
    const snapshot = session.toSnapshot();
    const lean = createLeanSnapshot(session);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lean));
      } catch {
        // Ignore storage failure in private browsing
      }
    }

    try {
      const shortCode = getSessionShortCode(session.id);
      const existingRaw = localStorage.getItem(HISTORY_KEY);
      const map: Record<string, ResenhaSessionSnapshot> = existingRaw
        ? (JSON.parse(existingRaw) as Record<string, ResenhaSessionSnapshot>)
        : {};
      map[shortCode] = lean;
      localStorage.setItem(HISTORY_KEY, JSON.stringify(map));
    } catch {
      // Ignore history quota errors
    }
  }

  findByShortCode(code: string): ResenhaSession | null {
    try {
      const normalized = code.trim().toUpperCase();
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return null;
      const map = JSON.parse(raw) as Record<string, ResenhaSessionSnapshot>;
      const snap = map[normalized];
      if (!snap || snap.version !== 1) return null;
      return ResenhaSession.fromSnapshot(snap);
    } catch {
      return null;
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export interface ShortLinkResult {
  url: string;
  accessCode: string;
  isShortened: boolean;
}

/**
 * Encodes/decodes compact shareable URLs (`#k=aB3x9Z` when Cloudflare KV is bound,
 * or `#r=...` dictionary-compressed Deflate fallback) and access codes (`RSN3-...`).
 */
export class UrlShareCodec {
  static encodeToUrl(session: ResenhaSession, view: 'edit' | 'summary' = 'edit'): string {
    const compact = encodeCompactDeflate(session);
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = view === 'summary' ? `r=${compact}` : `s=${compact}`;
    return url.toString();
  }

  static async createShortShareLink(
    session: ResenhaSession,
    view: 'edit' | 'summary' = 'summary',
  ): Promise<ShortLinkResult> {
    const payload = encodeCompactDeflate(session);
    const baseUrl = new URL(window.location.href);
    baseUrl.search = '';

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch('/api/s', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload, view }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; id?: string };
        if (data.ok && data.id) {
          baseUrl.hash = `k=${data.id}`;
          return {
            url: baseUrl.toString(),
            accessCode: `RES-${data.id}`,
            isShortened: true,
          };
        }
      }
    } catch {
      // Graceful fallback to self-contained URL when offline or KV is unbound
    }

    baseUrl.hash = view === 'summary' ? `r=${payload}` : `s=${payload}`;
    return {
      url: baseUrl.toString(),
      accessCode: `RSN3-${payload}`,
      isShortened: false,
    };
  }

  static decodeFromHash(hash: string): { session: ResenhaSession; isSummaryView: boolean } | null {
    const isCompactSummary = hash.startsWith('#r=');
    const isLegacySummary = hash.startsWith('#resumo=');
    const isEdit = hash.startsWith('#s=');
    if (!isCompactSummary && !isLegacySummary && !isEdit) return null;

    const prefixLen = isCompactSummary ? 3 : isLegacySummary ? 8 : 3;
    const rawPayload = hash.slice(prefixLen);

    if (isCompactSummary || isEdit) {
      const deflated = decodeCompactDeflate(rawPayload);
      if (deflated) {
        return { session: deflated, isSummaryView: isCompactSummary };
      }
      const legacyLz = decodeLegacyLzPayload(rawPayload);
      if (legacyLz) {
        return { session: legacyLz, isSummaryView: isCompactSummary };
      }
    }

    try {
      const json = LZString.decompressFromEncodedURIComponent(rawPayload);
      if (!json) return null;
      const parsed = JSON.parse(json) as ResenhaSessionSnapshot;
      if (parsed?.version !== 1) return null;
      return {
        session: ResenhaSession.fromSnapshot(parsed),
        isSummaryView: isLegacySummary || isCompactSummary,
      };
    } catch {
      return null;
    }
  }

  static async resolveHashAsync(
    hash: string,
  ): Promise<{ session: ResenhaSession; isSummaryView: boolean } | null> {
    if (hash.startsWith('#k=')) {
      const id = hash.slice(3).trim();
      if (!/^[a-zA-Z0-9]{4,12}$/.test(id)) return null;
      try {
        const res = await fetch(`/api/s?id=${encodeURIComponent(id)}`);
        if (!res.ok) return null;
        const data = (await res.json()) as { ok?: boolean; payload?: string; view?: string };
        if (!data.ok || !data.payload) return null;
        const session = decodeCompactDeflate(data.payload);
        if (!session) return null;
        return { session, isSummaryView: data.view !== 'edit' };
      } catch {
        return null;
      }
    }

    return UrlShareCodec.decodeFromHash(hash);
  }

  static encodeAccessCode(session: ResenhaSession): string {
    return `RSN3-${encodeCompactDeflate(session)}`;
  }

  static decodeAccessCode(
    rawInput: string,
    localRepo?: LocalStorageSessionRepository,
  ): ResenhaSession | null {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;

    const hashMatch = trimmed.match(/#(r|resumo|s)=([^\s]+)/);
    if (hashMatch) {
      const decoded = UrlShareCodec.decodeFromHash(`#${hashMatch[1]}=${hashMatch[2]}`);
      if (decoded) return decoded.session;
    }

    const cleanCode = trimmed.replace(/\s+/g, '');
    if (cleanCode.startsWith('RSN3-')) {
      return decodeCompactDeflate(cleanCode.slice('RSN3-'.length));
    }

    if (cleanCode.startsWith('RSN2-')) {
      return decodeLegacyLzPayload(cleanCode.slice('RSN2-'.length));
    }

    if (cleanCode.startsWith('RSN1-')) {
      try {
        const payload = cleanCode.slice('RSN1-'.length);
        const json = LZString.decompressFromEncodedURIComponent(payload);
        if (!json) return null;
        const parsed = JSON.parse(json) as ResenhaSessionSnapshot;
        if (parsed?.version !== 1) return null;
        return ResenhaSession.fromSnapshot(parsed);
      } catch {
        return null;
      }
    }

    if (localRepo) {
      return localRepo.findByShortCode(trimmed);
    }

    return null;
  }

  static async resolveAccessCodeAsync(
    rawInput: string,
    localRepo?: LocalStorageSessionRepository,
  ): Promise<ResenhaSession | null> {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;

    const keyHash = trimmed.match(/#k=([a-zA-Z0-9]{4,12})/);
    if (keyHash) {
      const resolved = await UrlShareCodec.resolveHashAsync(`#k=${keyHash[1]}`);
      if (resolved) return resolved.session;
    }

    // Try remote KV short code RES-<id> (6+ lowercase/mixed ID) before falling back to local history
    const remoteMatch = trimmed.match(/^RES-([a-zA-Z0-9]{5,12})$/i);
    if (remoteMatch) {
      const resolved = await UrlShareCodec.resolveHashAsync(`#k=${remoteMatch[1]}`);
      if (resolved) return resolved.session;
    }

    return UrlShareCodec.decodeAccessCode(trimmed, localRepo);
  }

  static formatWhatsAppSummary(
    session: ResenhaSession,
    report: SettlementReport,
    accessCode?: string,
  ): string {
    const lines: string[] = [
      `🧾 *${session.title}*`,
      `Total das notas: *${report.grandTotalAllReceipts.formatBrl()}*`,
      '',
      '👥 *Resumo por pessoa:*',
    ];

    for (const p of report.participantSummaries) {
      lines.push(`• ${p.participantName}: *${p.consumedTotal.formatBrl()}*`);
    }

    if (report.transfers.length > 0) {
      lines.push('', '💸 *Acerto via Pix:*');
      for (const t of report.transfers) {
        lines.push(
          `• ${t.fromParticipantName} → ${t.toReceiverName}: *${t.amount.formatBrl()}* (Chave: ${t.pixKeyFormatted})`,
        );
      }
    }

    if (report.totalUnassigned.isPositive()) {
      lines.push(
        '',
        `⚠️ Ainda faltam ${report.totalUnassigned.formatBrl()} em itens sem divisão.`,
      );
    }

    if (accessCode) {
      lines.push('', `🔎 *Código do resumo:*`, accessCode);
    }

    return lines.join('\n');
  }
}
