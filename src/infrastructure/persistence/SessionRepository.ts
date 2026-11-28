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

type CompactItem = [
  desc: string,
  qty: number,
  unit: number | string,
  totalCents: number,
  allocMode: 0 | 1,
  claims: number[],
];

type CompactReceipt = [
  store: string,
  paidIdx: number,
  extraCents: number,
  discountCents: number,
  items: CompactItem[],
];

type CompactReceiver = [
  name: string,
  key: string,
  city: string,
  linkedIdx: number,
  ruleIdx: number,
  ruleVal: number,
];

type CompactPayload = [
  title: string,
  modeIdx: 0 | 1,
  participants: string[],
  receipts: CompactReceipt[],
  receivers: CompactReceiver[],
];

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

function toUrlSafeBase64(b64: string): string {
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromUrlSafeBase64(safe: string): string {
  const std = safe.replace(/-/g, '+').replace(/_/g, '/');
  const pad = std.length % 4 === 0 ? '' : '='.repeat(4 - (std.length % 4));
  return `${std}${pad}`;
}

function encodeCompactPayload(session: ResenhaSession): string {
  const snap = session.toSnapshot();
  const partIndex = new Map<string, number>();
  snap.participants.forEach((p, idx) => partIndex.set(p.id, idx));

  const compactReceipts: CompactReceipt[] = snap.receipts.map((r) => [
    r.storeName,
    r.paidByParticipantId ? (partIndex.get(r.paidByParticipantId) ?? -1) : -1,
    r.extraFeeCents,
    r.discountCents,
    r.items.map((it) => {
      const unitIdx = UNITS.indexOf(it.unit as (typeof UNITS)[number]);
      const claims: number[] = [];
      for (const [pid, w] of Object.entries(it.claims)) {
        const idx = partIndex.get(pid);
        if (idx !== undefined && w > 0) {
          claims.push(idx, w);
        }
      }
      return [
        it.description,
        it.quantity,
        unitIdx >= 0 ? unitIdx : it.unit,
        it.totalPriceCents,
        it.allocationMode === 'by_quantity' ? 1 : 0,
        claims,
      ];
    }),
  ]);

  const compactReceivers: CompactReceiver[] = snap.pixReceivers.map((rx) => {
    const ruleIdx = Math.max(0, RULES.indexOf(rx.rule));
    const ruleVal =
      rx.rule === 'fixed_amount' ? (rx.fixedAmountCents ?? 0) : (rx.percentage ?? 100);
    return [
      rx.name,
      rx.pixKeyRaw,
      rx.city,
      rx.linkedParticipantId ? (partIndex.get(rx.linkedParticipantId) ?? -1) : -1,
      ruleIdx,
      ruleVal,
    ];
  });

  const payload: CompactPayload = [
    snap.title,
    snap.mode === 'admin_assign' ? 1 : 0,
    snap.participants.map((p) => p.name),
    compactReceipts,
    compactReceivers,
  ];

  const b64 = LZString.compressToBase64(JSON.stringify(payload));
  return toUrlSafeBase64(b64);
}

function decodeCompactPayload(encoded: string): ResenhaSession | null {
  try {
    const json = LZString.decompressFromBase64(fromUrlSafeBase64(encoded));
    if (!json) return null;
    const data = JSON.parse(json) as CompactPayload;
    if (!Array.isArray(data) || data.length < 5) return null;

    const [title, modeIdx, participantNames, receiptsRaw, receiversRaw] = data;
    const participants = participantNames.map((name, idx) => ({
      id: `p_${idx}`,
      name,
      colorIndex: idx,
    }));

    const mode: SplitMode = modeIdx === 1 ? 'admin_assign' : 'self_select';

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
          const allocationMode: ItemAllocationMode = allocIdx === 1 ? 'by_quantity' : 'by_consumers';
          const unit = typeof unitRef === 'number' ? (UNITS[unitRef] ?? 'UN') : unitRef;
          return {
            id: `rec_${rIdx}_it_${iIdx}`,
            lineNumber: iIdx + 1,
            code: '',
            description: desc,
            quantity: qty,
            unit,
            unitPriceCents: Math.round(totalPriceCents / (qty || 1)),
            totalPriceCents,
            allocationMode,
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

export function getSessionShortCode(sessionId: string): string {
  const clean = sessionId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = clean.slice(-4).padStart(4, '0');
  return `RES-${suffix}`;
}

/**
 * LocalStorage implementation of ISessionRepository.
 * Drops heavy image thumbnails only if quota is exceeded and indexes short codes locally.
 */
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

/**
 * Encodes/decodes compact shareable URLs and self-contained access codes (`RSN2-...`)
 * with backward support for legacy `RSN1-...` and `#s=` / `#resumo=` hashes.
 */
export class UrlShareCodec {
  static encodeToUrl(session: ResenhaSession, view: 'edit' | 'summary' = 'edit'): string {
    const compact = encodeCompactPayload(session);
    const url = new URL(window.location.href);
    url.hash = view === 'summary' ? `r=${compact}` : `s=${compact}`;
    return url.toString();
  }

  static decodeFromHash(hash: string): { session: ResenhaSession; isSummaryView: boolean } | null {
    const isCompactSummary = hash.startsWith('#r=');
    const isLegacySummary = hash.startsWith('#resumo=');
    const isEdit = hash.startsWith('#s=');
    if (!isCompactSummary && !isLegacySummary && !isEdit) return null;

    const prefixLen = isCompactSummary ? 3 : isLegacySummary ? 8 : 3;
    const rawPayload = hash.slice(prefixLen);

    if (isCompactSummary || isEdit) {
      const compactDecoded = decodeCompactPayload(rawPayload);
      if (compactDecoded) {
        return { session: compactDecoded, isSummaryView: isCompactSummary };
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

  static encodeAccessCode(session: ResenhaSession): string {
    return `RSN2-${encodeCompactPayload(session)}`;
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
    if (cleanCode.startsWith('RSN2-')) {
      return decodeCompactPayload(cleanCode.slice('RSN2-'.length));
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
