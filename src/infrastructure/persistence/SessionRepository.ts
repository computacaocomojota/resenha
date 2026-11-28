import LZString from 'lz-string';
import { ResenhaSession, type ResenhaSessionSnapshot } from '../../domain/session/ResenhaSession';
import type { SettlementReport } from '../../domain/session/SettlementCalculator';

export interface ISessionRepository {
  load(): ResenhaSession | null;
  save(session: ResenhaSession): void;
  clear(): void;
}

const STORAGE_KEY = 'resenha_split_session_v1';
const HISTORY_KEY = 'resenha_split_history_v1';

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
 * Encodes/decodes a lean session snapshot into shareable URLs and self-contained access codes
 * (`RSN1-...`) so anyone can inspect the transparent bill summary without a backend.
 */
export class UrlShareCodec {
  static encodeToUrl(session: ResenhaSession, view: 'edit' | 'summary' = 'edit'): string {
    const lean = createLeanSnapshot(session);
    const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(lean));
    const url = new URL(window.location.href);
    url.hash = view === 'summary' ? `resumo=${compressed}` : `s=${compressed}`;
    return url.toString();
  }

  static decodeFromHash(hash: string): { session: ResenhaSession; isSummaryView: boolean } | null {
    const isSummaryView = hash.startsWith('#resumo=');
    const isEditView = hash.startsWith('#s=');
    if (!isSummaryView && !isEditView) return null;

    try {
      const compressed = hash.slice(isSummaryView ? '#resumo='.length : '#s='.length);
      const json = LZString.decompressFromEncodedURIComponent(compressed);
      if (!json) return null;
      const parsed = JSON.parse(json) as ResenhaSessionSnapshot;
      if (parsed?.version !== 1) return null;
      return {
        session: ResenhaSession.fromSnapshot(parsed),
        isSummaryView,
      };
    } catch {
      return null;
    }
  }

  static encodeAccessCode(session: ResenhaSession): string {
    const lean = createLeanSnapshot(session);
    const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(lean));
    return `RSN1-${compressed}`;
  }

  static decodeAccessCode(
    rawInput: string,
    localRepo?: LocalStorageSessionRepository,
  ): ResenhaSession | null {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;

    // 1. Check if user pasted a full share URL
    const hashMatch = trimmed.match(/#(resumo|s)=([^\s]+)/);
    if (hashMatch) {
      const decoded = UrlShareCodec.decodeFromHash(`#${hashMatch[1]}=${hashMatch[2]}`);
      if (decoded) return decoded.session;
    }

    // 2. Check self-contained RSN1-<code>
    const cleanCode = trimmed.replace(/\s+/g, '');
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

    // 3. Fallback: local device short code (e.g. RES-A1B2)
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
      lines.push('', `🔎 *Código de transparência (cole no app para conferir tudo):*`, accessCode);
    }

    return lines.join('\n');
  }
}
