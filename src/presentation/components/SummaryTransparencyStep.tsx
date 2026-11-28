import {
  ArrowLeft,
  ArrowRightLeft,
  Check,
  Copy,
  Eye,
  KeyRound,
  Link2,
  QrCode,
  ReceiptText,
  Share2,
  UserCheck,
  Users,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { DirectReceiptPayment } from '../../domain/session/SettlementCalculator';
import { UrlShareCodec, type ShortLinkResult } from '../../infrastructure/persistence/SessionRepository';
import { useResenha } from '../context/ResenhaContext';

function PixQrPreview({ payload }: { payload: string }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(payload, {
      width: 200,
      margin: 2,
      color: { dark: '#1F1C18', light: '#FFFDF9' },
    }).then((url) => {
      if (active) setDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [payload]);

  if (!dataUrl) return null;
  return (
    <img
      src={dataUrl}
      alt="QR Code Pix"
      className="mx-auto mt-3 h-40 w-40 rounded-xl border border-[#EFE9DF] bg-[#FFFDF9] p-1"
    />
  );
}

function DirectPaymentCard({ payment }: { payment: DirectReceiptPayment }) {
  const {
    actions: { announce },
  } = useResenha();
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const handleCopy = async () => {
    if (!payment.brCodePayload) return;
    await navigator.clipboard.writeText(payment.brCodePayload);
    setCopied(true);
    announce(`Pix de ${payment.amount.formatBrl()} para ${payment.toName} copiado.`);
    setTimeout(() => setCopied(false), 2200);
  };

  return (
    <article className="rounded-2xl border border-[#166534]/25 bg-[#FFFDF9] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#6B6258]">
            Pagar para <strong className="text-[#166534]">{payment.toName}</strong>
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B6258]">
            Ref.: {payment.receiptTitles.join(', ')}
          </p>
          {payment.pixKeyFormatted ? (
            <p className="mt-1 font-mono text-xs font-semibold text-[#1F1C18] break-all">
              {payment.pixKeyTypeLabel}: {payment.pixKeyFormatted}
            </p>
          ) : (
            <p className="mt-1 text-xs font-semibold text-[#B45309]">
              Chave Pix de {payment.toName} ainda não cadastrada.
            </p>
          )}
        </div>

        <span className="shrink-0 font-display text-xl font-extrabold text-[#1F1C18] tabular-money">
          {payment.amount.formatBrl()}
        </span>
      </div>

      {/* Itens que geraram essa transferência */}
      {payment.itemLines.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-xl bg-[#FAF7F2] px-3 py-2 text-[11px] text-[#6B6258]">
          {payment.itemLines.map((l, i) => (
            <li key={`${l.itemDescription}_${i}`} className="flex justify-between gap-2">
              <span className="truncate">
                {l.itemDescription} ({l.receiptTitle})
              </span>
              <span className="shrink-0 font-semibold text-[#1F1C18] tabular-money">
                {l.share.formatBrl()}
              </span>
            </li>
          ))}
        </ul>
      )}

      {payment.brCodePayload && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors ${
              copied
                ? 'bg-[#166534] text-[#FFFDF9]'
                : 'bg-[#1F1C18] text-[#FFFDF9] hover:bg-[#35302A]'
            }`}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copied ? 'Pix Copia e Cola copiado!' : `Copiar Pix (${payment.amount.formatBrl()})`}</span>
          </button>
          <button
            type="button"
            onClick={() => setQrOpen((v) => !v)}
            aria-expanded={qrOpen}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-xs font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            <QrCode className="h-4 w-4" />
            <span>{qrOpen ? 'Ocultar' : 'QR Code'}</span>
          </button>
        </div>
      )}

      {qrOpen && payment.brCodePayload && <PixQrPreview payload={payment.brCodePayload} />}
    </article>
  );
}

function AllParticipantsAndAuditView() {
  const {
    state: { session, settlement, revision },
    actions: { setSummaryViewerId, createShortShareLink, generateAccessCode, generateShareUrl, announce },
    meta: { participants, receipts, shortCode },
  } = useResenha();

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [shortLinkCache, setShortLinkCache] = useState<ShortLinkResult | null>(null);

  useEffect(() => {
    let active = true;
    void createShortShareLink('summary').then((res) => {
      if (active) setShortLinkCache(res);
    });
    return () => {
      active = false;
    };
  }, [createShortShareLink, revision]);

  const accessCode = shortLinkCache?.accessCode ?? generateAccessCode();
  const shareUrl = shortLinkCache?.url ?? generateShareUrl('summary');

  return (
    <div className="space-y-6">
      {/* Resumo de cada participante (com clique para abrir a visão individual) */}
      <div className="space-y-2.5">
        <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
          Resumo de todos os participantes
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {settlement.participantSummaries.map((s) => {
            const pObj = participants.find((p) => p.id === s.participantId);
            const payments = settlement.directPaymentsByParticipant.get(s.participantId) ?? [];
            return (
              <article
                key={s.participantId}
                className="rounded-2xl border border-[#1F1C18]/10 bg-[#FFFDF9] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {pObj && (
                      <span
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-[#FFFDF9]"
                        style={{ backgroundColor: pObj.colorStyle.dot }}
                        aria-hidden="true"
                      >
                        {pObj.initials}
                      </span>
                    )}
                    <h4 className="font-display text-base font-bold text-[#1F1C18]">
                      {s.participantName}
                    </h4>
                  </div>
                  <span className="font-display text-lg font-extrabold text-[#1F1C18] tabular-money">
                    {s.consumedTotal.formatBrl()}
                  </span>
                </div>

                {s.alreadyPaidReceiptsTotal.isPositive() && (
                  <p className="mt-1 text-[11px] font-semibold text-[#166534]">
                    Pagou no caixa: {s.alreadyPaidReceiptsTotal.formatBrl()}
                  </p>
                )}

                <ul className="mt-2.5 space-y-1 border-t border-[#EFE9DF] pt-2 text-xs">
                  {s.itemLines.length === 0 ? (
                    <li className="text-[#6B6258]">Nenhum item atribuído.</li>
                  ) : (
                    s.itemLines.map((line, i) => (
                      <li
                        key={`${line.receiptId}_${i}`}
                        className="flex items-center justify-between gap-2 text-[#6B6258]"
                      >
                        <span className="truncate">{line.itemDescription}</span>
                        <span className="shrink-0 font-semibold text-[#1F1C18] tabular-money">
                          {line.share.formatBrl()}
                        </span>
                      </li>
                    ))
                  )}
                </ul>

                <div className="mt-3 flex items-center justify-between border-t border-[#EFE9DF] pt-2.5">
                  <span className="text-[11px] text-[#6B6258]">
                    {payments.length === 0
                      ? 'Sem Pix a pagar'
                      : `${payments.length} Pix a enviar`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSummaryViewerId(s.participantId)}
                    className="text-xs font-bold text-[#D94E28] hover:underline"
                  >
                    Abrir visão de {s.participantName}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Auditoria transparente nota por nota */}
      <div className="space-y-3">
        <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
          Auditoria transparente por nota fiscal
        </h3>
        {receipts.map((receipt) => {
          const payer = participants.find((p) => p.id === receipt.paidByParticipantId);
          return (
            <article
              key={receipt.id}
              className="overflow-hidden rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#1F1C18]/15 bg-[#FAF7F2]/80 px-4 py-3">
                <div className="flex items-center gap-2">
                  <ReceiptText className="h-4 w-4 text-[#D94E28]" aria-hidden="true" />
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#1F1C18]">
                      {receipt.storeName}
                    </h4>
                    <p className="text-[11px] text-[#6B6258]">
                      {receipt.items.length} itens
                      {payer ? ` · Pago no caixa por ${payer.name}` : ''}
                    </p>
                  </div>
                </div>
                <span className="font-display text-base font-extrabold text-[#1F1C18] tabular-money">
                  {receipt.grandTotal().formatBrl()}
                </span>
              </div>

              <ul className="divide-y divide-[#EFE9DF]">
                {receipt.items.map((item) => {
                  const shares = item.computeShares();
                  return (
                    <li key={item.id} className="px-4 py-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-bold text-[#1F1C18]">
                          {item.quantity} {item.unit} · {item.description}
                        </span>
                        <span className="shrink-0 text-xs font-extrabold text-[#1F1C18] tabular-money">
                          {item.totalPrice.formatBrl()}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {shares.size === 0 ? (
                          <span className="text-[11px] font-semibold text-[#A33112]">
                            Item ainda sem divisão
                          </span>
                        ) : (
                          participants
                            .filter((p) => shares.has(p.id))
                            .map((p) => (
                              <span
                                key={p.id}
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${p.colorStyle.bg} ${p.colorStyle.text} ${p.colorStyle.border}`}
                              >
                                <span>{p.name}</span>
                                <span className="tabular-money">{shares.get(p.id)?.formatBrl()}</span>
                              </span>
                            ))
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>

      {/* Compartilhamento */}
      <div className="rounded-2xl border border-[#EFE9DF] bg-[#FFFDF9] p-4">
        <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#1F1C18]">
          <span className="inline-flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-[#D94E28]" aria-hidden="true" />
            <span>Código compacto do resumo ({shortCode})</span>
          </span>
          <span className="text-[11px] font-medium text-[#6B6258] tabular-money">
            {accessCode.length} caracteres
          </span>
        </div>
        <p
          data-testid="summary-access-code"
          className="mt-1.5 truncate rounded-lg bg-[#FAF7F2] px-2.5 py-2 font-mono text-xs text-[#1F1C18] select-all"
          title={accessCode}
        >
          {accessCode}
        </p>
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(accessCode);
              setCopiedCode(true);
              announce('Código de acesso copiado.');
              setTimeout(() => setCopiedCode(false), 2000);
            }}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#1F1C18] px-3 text-xs font-bold text-[#FFFDF9]"
          >
            {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedCode ? 'Código copiado!' : 'Copiar código'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(shareUrl);
              setCopiedLink(true);
              announce('Link do resumo copiado.');
              setTimeout(() => setCopiedLink(false), 2000);
            }}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#1F1C18]/15 bg-[#FAF7F2] px-3 text-xs font-bold text-[#1F1C18]"
          >
            {copiedLink ? <Check className="h-3.5 w-3.5 text-[#166534]" /> : <Link2 className="h-3.5 w-3.5" />}
            <span>{copiedLink ? 'Link copiado!' : 'Copiar link'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(
                UrlShareCodec.formatWhatsAppSummary(session, settlement, accessCode),
              );
              setCopiedSummary(true);
              announce('Resumo para WhatsApp copiado.');
              setTimeout(() => setCopiedSummary(false), 2000);
            }}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#166534] px-3 text-xs font-bold text-[#FFFDF9]"
          >
            {copiedSummary ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
            <span>{copiedSummary ? 'Copiado!' : 'WhatsApp'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function SummaryTransparencyStep() {
  const {
    state: { session, summaryViewerId, settlement },
    actions: { setSummaryViewerId, generateAccessCode, setStep },
    meta: { participants, receipts },
  } = useResenha();

  const [personalTab, setPersonalTab] = useState<'mine' | 'others'>('mine');

  // Reset sub-tab to 'mine' whenever the user selects a specific participant
  useEffect(() => {
    if (summaryViewerId && summaryViewerId !== 'all') {
      setPersonalTab('mine');
    }
  }, [summaryViewerId]);

  const accessCode = generateAccessCode();

  // Tela 1: Seleção do próprio nome ao entrar no resumo
  if (summaryViewerId === null) {
    return (
      <section aria-labelledby="summary-picker-heading" className="space-y-6 pb-16">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#166534]/12 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#166534]">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Transparência · {session.title}</span>
          </span>
          <h2
            id="summary-picker-heading"
            className="font-display text-2xl font-extrabold tracking-tight text-[#1F1C18] sm:text-3xl"
          >
            Quem é você nesta resenha?
          </h2>
          <p className="text-sm leading-relaxed text-[#6B6258]">
            Selecione seu nome para ver exatamente o que você consumiu e a chave Pix de quem pagou
            pelos seus itens.
          </p>
        </div>

        {participants.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#1F1C18]/15 bg-[#FFFDF9] p-6 text-center text-sm text-[#6B6258]">
            Nenhum participante cadastrado ainda nesta resenha.
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="Selecionar participante">
            {participants.map((p) => {
              const summary = settlement.participantSummaries.find(
                (s) => s.participantId === p.id,
              );
              const payments = settlement.directPaymentsByParticipant.get(p.id) ?? [];
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setSummaryViewerId(p.id)}
                    className="flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9] p-4 text-left transition-colors hover:border-[#D94E28] hover:bg-[#FFFDF9]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-[#FFFDF9]"
                        style={{ backgroundColor: p.colorStyle.dot }}
                        aria-hidden="true"
                      >
                        {p.initials}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-display text-base font-bold text-[#1F1C18]">
                          {p.name}
                        </p>
                        <p className="text-xs text-[#6B6258]">
                          {summary?.itemLines.length ?? 0} itens ·{' '}
                          {payments.length === 0
                            ? 'Nada a transferir'
                            : `${payments.length} Pix a pagar`}
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 font-display text-base font-extrabold text-[#1F1C18] tabular-money">
                      {summary?.consumedTotal.formatBrl() ?? 'R$ 0,00'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setSummaryViewerId('all')}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FFFDF9] px-4 py-2.5 text-sm font-bold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Ver resumo geral de todos</span>
          </button>

          <button
            type="button"
            onClick={() => setStep('pix')}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FAF7F2] px-4 py-2.5 text-sm font-semibold text-[#6B6258] hover:text-[#1F1C18]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Editar</span>
          </button>
        </div>

        {/* Código ocultável/disponível para teste e cópia rápida */}
        <p data-testid="summary-access-code" className="sr-only">
          {accessCode}
        </p>
      </section>
    );
  }

  // Visão geral de todos
  if (summaryViewerId === 'all') {
    return (
      <section aria-labelledby="summary-all-heading" className="space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#166534]/25 bg-[#FFFDF9] p-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#166534]/12 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#166534]">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Visão Geral · Transparência</span>
            </span>
            <h2 id="summary-all-heading" className="mt-1.5 font-display text-2xl font-extrabold text-[#1F1C18]">
              {session.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setSummaryViewerId(null)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1F1C18]/15 bg-[#FAF7F2] px-3 text-xs font-bold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            <UserCheck className="h-3.5 w-3.5 text-[#D94E28]" aria-hidden="true" />
            <span>Escolher meu nome</span>
          </button>
        </div>

        <AllParticipantsAndAuditView />

        <div>
          <button
            type="button"
            onClick={() => setStep('pix')}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FFFDF9] px-5 py-3 text-sm font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Voltar / Editar resenha</span>
          </button>
        </div>
      </section>
    );
  }

  // Tela 2: Resumo individual da pessoa selecionada + aba "Ver resumo dos outros"
  const selectedParticipant = participants.find((p) => p.id === summaryViewerId);
  const mySummary = settlement.participantSummaries.find(
    (s) => s.participantId === summaryViewerId,
  );
  const myPayments = settlement.directPaymentsByParticipant.get(summaryViewerId) ?? [];

  if (!selectedParticipant || !mySummary) {
    return null;
  }

  // Detalhamento item a item consumido pela pessoa selecionada, com quem dividiu
  const myConsumedItems = receipts.flatMap((receipt) => {
    const buyer = participants.find((p) => p.id === receipt.paidByParticipantId);
    return receipt.items
      .map((item) => {
        const shares = item.computeShares();
        const myShare = shares.get(selectedParticipant.id);
        if (!myShare || !myShare.isPositive()) return null;
        const coConsumers = participants
          .filter((p) => p.id !== selectedParticipant.id && shares.has(p.id))
          .map((p) => p.name);
        return {
          key: `${receipt.id}_${item.id}`,
          receiptTitle: receipt.storeName,
          buyerName: buyer?.name,
          itemDescription: item.description,
          totalItemPrice: item.totalPrice,
          myShare,
          coConsumers,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  });

  return (
    <section aria-labelledby="personal-summary-heading" className="space-y-6 pb-16">
      {/* Cabeçalho da pessoa selecionada */}
      <div className="rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-[#FFFDF9]"
              style={{ backgroundColor: selectedParticipant.colorStyle.dot }}
              aria-hidden="true"
            >
              {selectedParticipant.initials}
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#D94E28]">
                {session.title}
              </p>
              <h2
                id="personal-summary-heading"
                className="font-display text-2xl font-extrabold text-[#1F1C18]"
              >
                Resumo de {selectedParticipant.name}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSummaryViewerId(null)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#1F1C18]/15 bg-[#FAF7F2] px-3 text-xs font-bold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Trocar pessoa</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-[#FAF7F2] p-3">
            <p className="text-[11px] font-semibold text-[#6B6258]">Você consumiu</p>
            <p className="font-display text-xl font-extrabold text-[#1F1C18] tabular-money">
              {mySummary.consumedTotal.formatBrl()}
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF7F2] p-3">
            <p className="text-[11px] font-semibold text-[#6B6258]">Total no Pix a pagar</p>
            <p className="font-display text-xl font-extrabold text-[#166534] tabular-money">
              {myPayments
                .reduce((acc, p) => acc + p.amount.cents, 0) === 0
                ? 'R$ 0,00'
                : myPayments
                    .reduce((acc, p) => acc.add(p.amount), mySummary.consumedTotal.multiply(0))
                    .formatBrl()}
            </p>
          </div>
        </div>

        {mySummary.alreadyPaidReceiptsTotal.isPositive() && (
          <p className="mt-3 rounded-xl bg-[#166534]/10 px-3 py-2 text-xs font-semibold text-[#166534]">
            Você já pagou {mySummary.alreadyPaidReceiptsTotal.formatBrl()} no caixa — os itens das
            suas próprias notas não aparecem como Pix a pagar.
          </p>
        )}

        {/* Abas: Meu resumo vs Ver resumo dos outros */}
        <div
          className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-[#FAF7F2] p-1"
          role="tablist"
          aria-label="Visualização do resumo"
        >
          <button
            type="button"
            role="tab"
            aria-selected={personalTab === 'mine'}
            onClick={() => setPersonalTab('mine')}
            className={`min-h-[40px] rounded-lg px-3 text-xs font-bold transition-colors ${
              personalTab === 'mine'
                ? 'bg-[#1F1C18] text-[#FFFDF9]'
                : 'text-[#6B6258] hover:text-[#1F1C18]'
            }`}
          >
            Meu resumo
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={personalTab === 'others'}
            onClick={() => setPersonalTab('others')}
            className={`min-h-[40px] rounded-lg px-3 text-xs font-bold transition-colors ${
              personalTab === 'others'
                ? 'bg-[#1F1C18] text-[#FFFDF9]'
                : 'text-[#6B6258] hover:text-[#1F1C18]'
            }`}
          >
            Ver resumo dos outros
          </button>
        </div>
      </div>

      {personalTab === 'mine' ? (
        <div className="space-y-6">
          {/* O que você consumiu */}
          <div className="space-y-2.5">
            <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
              O que você consumiu ({myConsumedItems.length}{' '}
              {myConsumedItems.length === 1 ? 'item' : 'itens'})
            </h3>

            {myConsumedItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#1F1C18]/15 bg-[#FFFDF9] p-5 text-center text-xs text-[#6B6258]">
                Nenhum item foi marcado para {selectedParticipant.name}.
              </div>
            ) : (
              <ul className="divide-y divide-[#EFE9DF] overflow-hidden rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9]">
                {myConsumedItems.map((entry) => (
                  <li key={entry.key} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1F1C18]">
                          {entry.itemDescription}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#6B6258]">
                          {entry.receiptTitle}
                          {entry.buyerName ? ` · Comprado por ${entry.buyerName}` : ''}
                          {entry.coConsumers.length > 0
                            ? ` · Dividido com ${entry.coConsumers.join(', ')}`
                            : ' · Só você'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-display text-base font-extrabold text-[#1F1C18] tabular-money">
                          {entry.myShare.formatBrl()}
                        </p>
                        {entry.coConsumers.length > 0 && (
                          <p className="text-[10px] text-[#6B6258] tabular-money">
                            de {entry.totalItemPrice.formatBrl()}
                          </p>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Chaves Pix das pessoas que ela tem que pagar */}
          <div className="space-y-2.5">
            <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
              Chave Pix de quem você tem que pagar
            </h3>
            {myPayments.length === 0 ? (
              <div className="rounded-2xl border border-[#166534]/20 bg-[#FFFDF9] p-4 text-xs font-medium text-[#166534]">
                Você não tem nenhum Pix pendente para pagar nesta resenha.
              </div>
            ) : (
              <div className="space-y-3">
                {myPayments.map((payment) => (
                  <DirectPaymentCard key={payment.id} payment={payment} />
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <AllParticipantsAndAuditView />
      )}

      <div>
        <button
          type="button"
          onClick={() => setStep('pix')}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FFFDF9] px-5 py-3 text-sm font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Editar ou voltar para o Pix</span>
        </button>
      </div>

      <p data-testid="summary-access-code" className="sr-only">
        {accessCode}
      </p>
    </section>
  );
}
