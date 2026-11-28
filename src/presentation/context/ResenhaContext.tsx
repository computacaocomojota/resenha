import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { PixReceiver } from '../../domain/pix/PixReceiver';
import { Receipt } from '../../domain/receipt/Receipt';
import { ReceiptItem, type ItemAllocationMode } from '../../domain/receipt/ReceiptItem';
import { Participant } from '../../domain/session/Participant';
import { ResenhaSession, type SplitMode } from '../../domain/session/ResenhaSession';
import type { SettlementReport } from '../../domain/session/SettlementCalculator';
import { Money } from '../../domain/shared/Money';
import {
  TesseractOcrService,
  type OcrProgressUpdate,
} from '../../infrastructure/ocr/TesseractOcrService';
import {
  getSessionShortCode,
  LocalStorageSessionRepository,
  UrlShareCodec,
  type ISessionRepository,
  type ShortLinkResult,
} from '../../infrastructure/persistence/SessionRepository';

export type WizardStep = 'participants' | 'receipts' | 'split' | 'pix' | 'summary';

export interface ScanTaskStatus {
  id: string;
  fileName: string;
  stage: OcrProgressUpdate['stage'];
  progress: number;
  message: string;
  warnings: string[];
  error?: string;
}

export interface ResenhaContextValue {
  state: {
    session: ResenhaSession;
    step: WizardStep;
    summaryViewerId: string | 'all' | null;
    settlement: SettlementReport;
    scanTasks: ScanTaskStatus[];
    announcement: string;
    revision: number;
  };
  actions: {
    setStep: (step: WizardStep) => void;
    setSummaryViewerId: (id: string | 'all' | null) => void;
    setTitle: (title: string) => void;
    setMode: (mode: SplitMode) => void;
    setActiveParticipant: (participantId: string | null) => void;
    addParticipant: (name: string) => void;
    addParticipantsBulk: (rawNames: string) => void;
    renameParticipant: (participantId: string, newName: string) => void;
    removeParticipant: (participantId: string) => void;
    uploadReceiptFiles: (files: FileList | File[]) => Promise<void>;
    loadSampleReceipts: () => Promise<void>;
    addManualReceipt: (title: string) => Receipt;
    removeReceipt: (receiptId: string) => void;
    updateReceiptMeta: (
      receiptId: string,
      patch: {
        storeName?: string;
        paidByParticipantId?: string;
        extraFeeReais?: number;
        discountReais?: number;
        declaredTotalReais?: number;
      },
    ) => void;
    addManualItem: (
      receiptId: string,
      payload: { description: string; quantity: number; unit: string; totalReais: number },
    ) => void;
    updateItem: (
      receiptId: string,
      itemId: string,
      patch: { description?: string; quantity?: number; unit?: string; totalReais?: number },
    ) => void;
    removeItem: (receiptId: string, itemId: string) => void;
    toggleItemParticipant: (receiptId: string, itemId: string, participantId: string) => void;
    setItemParticipantWeight: (
      receiptId: string,
      itemId: string,
      participantId: string,
      weight: number,
    ) => void;
    setItemAllocationMode: (
      receiptId: string,
      itemId: string,
      mode: ItemAllocationMode,
    ) => void;
    toggleItemCommon: (receiptId: string, itemId: string) => void;
    assignItemEquallyToAll: (receiptId: string, itemId: string) => void;
    clearItemClaims: (receiptId: string, itemId: string) => void;
    assignAllUnassignedEqually: () => void;
    addPixReceiver: (payload: {
      name: string;
      pixKeyRaw: string;
      city?: string;
      linkedParticipantId?: string;
    }) => void;
    updatePixReceiver: (
      receiverId: string,
      patch: {
        name?: string;
        pixKeyRaw?: string;
        city?: string;
        linkedParticipantId?: string;
        rule?: PixReceiver['rule'];
        percentage?: number;
        fixedReais?: number;
      },
    ) => void;
    removePixReceiver: (receiverId: string) => void;
    generateShareUrl: (view?: 'edit' | 'summary') => string;
    createShortShareLink: (view?: 'edit' | 'summary') => Promise<ShortLinkResult>;
    generateAccessCode: () => string;
    openByAccessCode: (rawCode: string) => Promise<boolean>;
    resetSession: () => void;
    announce: (text: string) => void;
  };
  meta: {
    participants: readonly Participant[];
    receipts: readonly Receipt[];
    pixReceivers: readonly PixReceiver[];
    isScanning: boolean;
    shortCode: string;
  };
}

const ResenhaContext = createContext<ResenhaContextValue | null>(null);

const SAMPLE_FILES = [
  { url: '/samples/IMG_9947.jpg', name: 'IMG_9947.jpg' },
  { url: '/samples/IMG_9948.jpg', name: 'IMG_9948.jpg' },
  { url: '/samples/IMG_9949.jpg', name: 'IMG_9949.jpg' },
];

export function ResenhaProvider({
  children,
  repository = new LocalStorageSessionRepository(),
}: {
  children: ReactNode;
  repository?: ISessionRepository;
}) {
  const repoRef = useRef<ISessionRepository>(repository);

  const [session, setSession] = useState<ResenhaSession>(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const fromUrl = UrlShareCodec.decodeFromHash(window.location.hash);
      if (fromUrl) return fromUrl.session;
    }
    return repoRef.current.load() ?? new ResenhaSession();
  });

  const [revision, setRevision] = useState(0);
  const [step, setStep] = useState<WizardStep>(() => {
    if (
      typeof window !== 'undefined' &&
      (window.location.hash.startsWith('#r=') || window.location.hash.startsWith('#resumo='))
    ) {
      return 'summary';
    }
    if (session.receipts.length > 0 && session.participants.length > 0) return 'split';
    if (session.participants.length > 0) return 'receipts';
    return 'participants';
  });
  const [scanTasks, setScanTasks] = useState<ScanTaskStatus[]>([]);
  const [summaryViewerId, setSummaryViewerId] = useState<string | 'all' | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const sessionRef = useRef<ResenhaSession>(session);
  sessionRef.current = session;

  const commit = useCallback((mutator: (s: ResenhaSession) => void) => {
    const current = sessionRef.current;
    mutator(current);
    repoRef.current.save(current);
    setRevision((r) => r + 1);
  }, []);

  const announce = useCallback((text: string) => {
    setAnnouncement('');
    requestAnimationFrame(() => setAnnouncement(text));
  }, []);

  useEffect(() => {
    repoRef.current.save(session);
  }, [session, revision]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;

    const loadFromHash = async () => {
      const hash = window.location.hash;
      if (!hash) return;
      const resolved = await UrlShareCodec.resolveHashAsync(hash);
      if (!active || !resolved) return;
      sessionRef.current = resolved.session;
      repoRef.current.save(resolved.session);
      setSession(resolved.session);
      setSummaryViewerId(null);
      setStep(resolved.isSummaryView ? 'summary' : 'split');
      setRevision((r) => r + 1);
    };

    if (window.location.hash.startsWith('#k=')) {
      void loadFromHash();
    }

    const onHashChange = () => {
      void loadFromHash();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      active = false;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  const settlement = useMemo(
    () => session.calculateSettlement(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, revision],
  );

  const uploadReceiptFiles = useCallback(
    async (fileInput: FileList | File[]) => {
      const files = Array.from(fileInput).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name));
      if (files.length === 0) return;

      for (const file of files) {
        const taskId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        setScanTasks((prev) => [
          ...prev,
          {
            id: taskId,
            fileName: file.name,
            stage: 'preprocessing',
            progress: 0.08,
            message: 'Preparando imagem...',
            warnings: [],
          },
        ]);

        try {
          const fallbackTitle = file.name.replace(/\.[^.]+$/, '');
          const { receipt, draft } = await TesseractOcrService.scanReceiptImage(
            file,
            fallbackTitle,
            (upd) => {
              setScanTasks((prev) =>
                prev.map((t) =>
                  t.id === taskId
                    ? { ...t, stage: upd.stage, progress: upd.progress, message: upd.message }
                    : t,
                ),
              );
            },
          );

          commit((s) => s.addReceipt(receipt));
          setScanTasks((prev) =>
            prev.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    progress: 1,
                    message: `${receipt.items.length} itens extraídos de ${receipt.storeName}`,
                    warnings: draft.warnings,
                  }
                : t,
            ),
          );
          announce(`Nota ${receipt.storeName} processada com ${receipt.items.length} itens.`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erro ao ler imagem.';
          setScanTasks((prev) =>
            prev.map((t) =>
              t.id === taskId ? { ...t, progress: 1, error: msg, message: 'Falha na leitura' } : t,
            ),
          );
        }
      }
    },
    [commit, announce],
  );

  const loadSampleReceipts = useCallback(async () => {
    const blobs: File[] = [];
    for (const sample of SAMPLE_FILES) {
      const res = await fetch(sample.url);
      if (!res.ok) continue;
      const blob = await res.blob();
      blobs.push(new File([blob], sample.name, { type: blob.type || 'image/jpeg' }));
    }
    if (blobs.length > 0) {
      await uploadReceiptFiles(blobs);
    }
  }, [uploadReceiptFiles]);

  const actions: ResenhaContextValue['actions'] = useMemo(
    () => ({
      setStep: (nextStep) => {
        if (nextStep === 'summary') {
          setSummaryViewerId(null);
        }
        setStep(nextStep);
      },
      setSummaryViewerId,
      setTitle: (title) => commit((s) => s.setTitle(title)),
      setMode: (mode) => {
        commit((s) => s.setMode(mode));
        announce(
          mode === 'self_select'
            ? 'Modo alterado: cada pessoa escolhe o que consumiu.'
            : 'Modo alterado: administrador distribui os itens.',
        );
      },
      setActiveParticipant: (id) => commit((s) => s.setActiveParticipant(id)),
      addParticipant: (name) => {
        if (!name.trim()) return;
        commit((s) => {
          s.addParticipant(name);
        });
        announce(`${name.trim()} adicionado à resenha.`);
      },
      addParticipantsBulk: (rawNames) => {
        if (!rawNames.trim()) return;
        commit((s) => {
          s.addParticipantsBulk(rawNames);
        });
        announce('Participantes adicionados.');
      },
      renameParticipant: (id, newName) => {
        if (!newName.trim()) return;
        commit((s) => s.renameParticipant(id, newName));
        announce(`Participante renomeado para ${newName.trim()}.`);
      },
      removeParticipant: (id) => commit((s) => s.removeParticipant(id)),
      uploadReceiptFiles,
      loadSampleReceipts,
      addManualReceipt: (title) => {
        const rec = new Receipt({
          id: `rec_${Date.now()}`,
          title: title.trim() || `Nota ${session.receipts.length + 1}`,
        });
        commit((s) => s.addReceipt(rec));
        return rec;
      },
      removeReceipt: (id) => commit((s) => s.removeReceipt(id)),
      updateReceiptMeta: (receiptId, patch) =>
        commit((s) => {
          const rec = s.findReceipt(receiptId);
          if (!rec) return;
          if (patch.storeName !== undefined) rec.setStoreName(patch.storeName);
          if ('paidByParticipantId' in patch) rec.setPaidBy(patch.paidByParticipantId);
          if (patch.declaredTotalReais !== undefined) {
            rec.setDeclaredTotal(Money.fromReais(Math.max(0, patch.declaredTotalReais)));
          }
          if (patch.extraFeeReais !== undefined || patch.discountReais !== undefined) {
            rec.setAdjustments(
              patch.extraFeeReais !== undefined
                ? Money.fromReais(patch.extraFeeReais)
                : rec.extraFee,
              patch.discountReais !== undefined
                ? Money.fromReais(patch.discountReais)
                : rec.discount,
            );
          }
        }),
      addManualItem: (receiptId, payload) =>
        commit((s) => {
          const rec = s.findReceipt(receiptId);
          if (!rec) return;
          const total = Money.fromReais(payload.totalReais);
          rec.addItem(
            new ReceiptItem({
              id: `${receiptId}_item_${Date.now()}`,
              lineNumber: rec.items.length + 1,
              description: payload.description,
              quantity: payload.quantity,
              unit: payload.unit,
              totalPrice: total,
            }),
          );
        }),
      updateItem: (receiptId, itemId, patch) =>
        commit((s) => {
          const item = s.findReceipt(receiptId)?.findItem(itemId);
          if (!item) return;
          item.updateDetails({
            description: patch.description,
            quantity: patch.quantity,
            unit: patch.unit,
            totalPrice:
              patch.totalReais !== undefined ? Money.fromReais(patch.totalReais) : undefined,
          });
        }),
      removeItem: (receiptId, itemId) =>
        commit((s) => s.findReceipt(receiptId)?.removeItem(itemId)),
      toggleItemParticipant: (receiptId, itemId, participantId) =>
        commit((s) => s.findReceipt(receiptId)?.findItem(itemId)?.toggleParticipantClaim(participantId)),
      setItemParticipantWeight: (receiptId, itemId, participantId, weight) =>
        commit((s) =>
          s.findReceipt(receiptId)?.findItem(itemId)?.setParticipantWeight(participantId, weight),
        ),
      setItemAllocationMode: (receiptId, itemId, mode) =>
        commit((s) => s.findReceipt(receiptId)?.findItem(itemId)?.setAllocationMode(mode)),
      toggleItemCommon: (receiptId, itemId) =>
        commit((s) => {
          const item = s.findReceipt(receiptId)?.findItem(itemId);
          if (!item) return;
          const ids = s.participants.map((p) => p.id);
          item.toggleCommon(ids);
        }),
      assignItemEquallyToAll: (receiptId, itemId) =>
        commit((s) => {
          const ids = s.participants.map((p) => p.id);
          s.findReceipt(receiptId)?.findItem(itemId)?.assignEquallyTo(ids);
        }),
      clearItemClaims: (receiptId, itemId) =>
        commit((s) => s.findReceipt(receiptId)?.findItem(itemId)?.clearClaims()),
      assignAllUnassignedEqually: () => {
        commit((s) => s.assignAllUnassignedEqually());
        announce('Itens restantes divididos igualmente entre todos.');
      },
      addPixReceiver: (payload) => {
        commit((s) => s.addPixReceiver(payload));
        announce(`Chave Pix de ${payload.name} adicionada.`);
      },
      updatePixReceiver: (receiverId, patch) =>
        commit((s) => {
          const rx = s.pixReceivers.find((r) => r.id === receiverId);
          if (!rx) return;
          rx.updateDetails({
            name: patch.name,
            pixKeyRaw: patch.pixKeyRaw,
            city: patch.city,
            linkedParticipantId: patch.linkedParticipantId,
            rule: patch.rule,
            percentage: patch.percentage,
            fixedAmount:
              patch.fixedReais !== undefined ? Money.fromReais(patch.fixedReais) : undefined,
          });
        }),
      removePixReceiver: (receiverId) => commit((s) => s.removePixReceiver(receiverId)),
      generateShareUrl: (view = 'summary') => UrlShareCodec.encodeToUrl(sessionRef.current, view),
      createShortShareLink: (view = 'summary') =>
        UrlShareCodec.createShortShareLink(sessionRef.current, view),
      generateAccessCode: () => UrlShareCodec.encodeAccessCode(sessionRef.current),
      openByAccessCode: async (rawCode) => {
        const localRepo =
          repoRef.current instanceof LocalStorageSessionRepository ? repoRef.current : undefined;
        const decoded = await UrlShareCodec.resolveAccessCodeAsync(rawCode, localRepo);
        if (!decoded) return false;
        sessionRef.current = decoded;
        repoRef.current.save(decoded);
        setSession(decoded);
        setSummaryViewerId(null);
        setStep('summary');
        setRevision((r) => r + 1);
        announce(`Resumo de ${decoded.title} carregado.`);
        return true;
      },
      resetSession: () => {
        repoRef.current.clear();
        const fresh = new ResenhaSession();
        sessionRef.current = fresh;
        setScanTasks([]);
        setSession(fresh);
        setSummaryViewerId(null);
        setStep('participants');
        setRevision((r) => r + 1);
        if (window.location.hash) {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        announce('Nova resenha iniciada.');
      },
      announce,
    }),
    [commit, announce, uploadReceiptFiles, loadSampleReceipts],
  );

  const isScanning = scanTasks.some((t) => t.progress < 1 && !t.error);

  const value: ResenhaContextValue = {
    state: {
      session,
      step,
      summaryViewerId,
      settlement,
      scanTasks,
      announcement,
      revision,
    },
    actions,
    meta: {
      participants: session.participants,
      receipts: session.receipts,
      pixReceivers: session.pixReceivers,
      isScanning,
      shortCode: getSessionShortCode(session.id),
    },
  };

  return <ResenhaContext value={value}>{children}</ResenhaContext>;
}

export function useResenha(): ResenhaContextValue {
  const ctx = use(ResenhaContext);
  if (!ctx) {
    throw new Error('useResenha must be used inside ResenhaProvider.');
  }
  return ctx;
}
