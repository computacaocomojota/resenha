import LZString from 'lz-string';
import { ResenhaSession, type ResenhaSessionSnapshot } from '../../domain/session/ResenhaSession';
import type { SettlementReport } from '../../domain/session/SettlementCalculator';

export interface ISessionRepository {
  load(): ResenhaSession | null;
  save(session: ResenhaSession): void;
  clear(): void;
}

const STORAGE_KEY = 'resenha_split_session_v1';

/**
 * LocalStorage implementation of ISessionRepository.
 * Drops heavy image thumbnails only if quota is exceeded.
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
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Fallback without thumbnailDataUrl if localStorage quota is tight
      const lean: ResenhaSessionSnapshot = {
        ...snapshot,
        receipts: snapshot.receipts.map((r) => ({
          ...r,
          thumbnailDataUrl: undefined,
          rawOcrText: undefined,
        })),
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lean));
      } catch {
        // Ignore storage failure in private browsing
      }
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
 * Encodes/decodes a lean session snapshot into URL hash so friends can open
 * a shared link on their own phones without requiring a backend database.
 */
export class UrlShareCodec {
  static encodeToUrl(session: ResenhaSession): string {
    const snap = session.toSnapshot();
    const lean: ResenhaSessionSnapshot = {
      ...snap,
      receipts: snap.receipts.map((r) => ({
        ...r,
        thumbnailDataUrl: undefined,
        rawOcrText: undefined,
      })),
    };
    const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(lean));
    const url = new URL(window.location.href);
    url.hash = `s=${compressed}`;
    return url.toString();
  }

  static decodeFromHash(hash: string): ResenhaSession | null {
    if (!hash.startsWith('#s=')) return null;
    try {
      const compressed = hash.slice(3);
      const json = LZString.decompressFromEncodedURIComponent(compressed);
      if (!json) return null;
      const parsed = JSON.parse(json) as ResenhaSessionSnapshot;
      if (parsed?.version !== 1) return null;
      return ResenhaSession.fromSnapshot(parsed);
    } catch {
      return null;
    }
  }

  static formatWhatsAppSummary(session: ResenhaSession, report: SettlementReport): string {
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

    return lines.join('\n');
  }
}
