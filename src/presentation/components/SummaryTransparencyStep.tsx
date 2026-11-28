import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  KeyRound,
  Link2,
  QrCode,
  ReceiptText,
  Share2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { UrlShareCodec } from '../../infrastructure/persistence/SessionRepository';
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

export function SummaryTransparencyStep() {
  const {
    state: { session, settlement },
    actions: { generateAccessCode, generateShareUrl, setStep, announce },
    meta: { participants, receipts, shortCode },
  } = useResenha();

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedPixId, setCopiedPixId] = useState<string | null>(null);
  const [openQrId, setOpenQrId] = useState<string | null>(null);

  const accessCode = generateAccessCode();

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(accessCode);
    setCopiedCode(true);
    announce('Código de acesso do resumo copiado.');
    setTimeout(() => setCopiedCode(false), 2200);
  };

  const handleCopyLink = async () => {
    await navigator.clipboard.writeText(generateShareUrl('summary'));
    setCopiedLink(true);
    announce('Link direto do resumo copiado.');
    setTimeout(() => setCopiedLink(false), 2200);
  };

  const handleCopyWhatsApp = async () => {
    const text = UrlShareCodec.formatWhatsAppSummary(session, settlement, accessCode);
    await navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    announce('Resumo com código copiado para WhatsApp.');
    setTimeout(() => setCopiedSummary(false), 2200);
  };

  return (
    <section aria-labelledby="summary-transparency-heading" className="space-y-6 pb-16">
      {/* Banner de Transparência */}
      <div className="rounded-2xl border border-[#166534]/25 bg-[#FFFDF9] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#166534]/12 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#166534]">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sessão de Resumo · Transparência</span>
            </span>
            <h2
              id="summary-transparency-heading"
              className="mt-2 font-display text-2xl font-extrabold text-[#1F1C18]"
            >
              {session.title}
            </h2>
            <p className="mt-0.5 text-xs text-[#6B6258]">
              Código local: <strong className="font-mono text-[#1F1C18]">{shortCode}</strong> ·{' '}
              {participants.length} pessoas · {receipts.length}{' '}
              {receipts.length === 1 ? 'nota' : 'notas'}
            </p>
          </div>

          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6258]">
              Total geral
            </p>
            <p className="font-display text-2xl font-extrabold text-[#1F1C18] tabular-money">
              {settlement.grandTotalAllReceipts.formatBrl()}
            </p>
          </div>
        </div>

        {/* Código compartilhável compacto */}
        <div className="mt-4 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] p-3">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#1F1C18]">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-[#D94E28]" aria-hidden="true" />
              <span>Código compacto do resumo</span>
            </span>
            <span className="text-[11px] font-medium text-[#6B6258] tabular-money">
              {accessCode.length} caracteres
            </span>
          </div>
          <p
            data-testid="summary-access-code"
            className="mt-1.5 truncate rounded-lg bg-[#FFFDF9] px-2.5 py-2 font-mono text-xs text-[#1F1C18] select-all"
            title={accessCode}
          >
            {accessCode}
          </p>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#1F1C18] px-3 text-xs font-bold text-[#FFFDF9] hover:bg-[#35302A]"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedCode ? 'Código copiado!' : 'Copiar código'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#1F1C18]/15 bg-[#FFFDF9] px-3 text-xs font-bold text-[#1F1C18] hover:bg-[#EFE9DF]"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-[#166534]" /> : <Link2 className="h-3.5 w-3.5" />}
              <span>{copiedLink ? 'Link copiado!' : 'Copiar link do resumo'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyWhatsApp()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#166534] px-3 text-xs font-bold text-[#FFFDF9] hover:bg-[#14532D]"
            >
              {copiedSummary ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
              <span>{copiedSummary ? 'Copiado!' : 'Enviar no WhatsApp'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Resumo por pessoa */}
      <div className="space-y-2.5">
        <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
          Quanto cada pessoa consumiu
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {settlement.participantSummaries.map((s) => (
            <article
              key={s.participantId}
              className="rounded-2xl border border-[#1F1C18]/10 bg-[#FFFDF9] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-base font-bold text-[#1F1C18]">
                  {s.participantName}
                </h4>
                <span className="font-display text-lg font-extrabold text-[#1F1C18] tabular-money">
                  {s.consumedTotal.formatBrl()}
                </span>
              </div>
              {s.alreadyPaidReceiptsTotal.isPositive() && (
                <p className="mt-0.5 text-[11px] font-semibold text-[#166534]">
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
            </article>
          ))}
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

      {/* Transferências Pix */}
      {settlement.transfers.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
            Acertos via Pix
          </h3>
          <div className="space-y-2.5">
            {settlement.transfers.map((t) => {
              const copied = copiedPixId === t.id;
              const qrOpen = openQrId === t.id;
              return (
                <article
                  key={t.id}
                  className="rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#6B6258]">
                        <strong className="text-[#1F1C18]">{t.fromParticipantName}</strong> →{' '}
                        <strong className="text-[#166534]">{t.toReceiverName}</strong>
                      </p>
                      <p className="text-[11px] text-[#6B6258]">
                        {t.pixKeyTypeLabel}: {t.pixKeyFormatted}
                      </p>
                    </div>
                    <span className="font-display text-lg font-extrabold text-[#1F1C18] tabular-money">
                      {t.amount.formatBrl()}
                    </span>
                  </div>

                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(t.brCodePayload);
                        setCopiedPixId(t.id);
                        setTimeout(() => setCopiedPixId(null), 2000);
                      }}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1F1C18] px-3 text-xs font-bold text-[#FFFDF9]"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? 'Pix copiado!' : 'Copiar Pix'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenQrId(qrOpen ? null : t.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-xs font-semibold text-[#1F1C18]"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>{qrOpen ? 'Ocultar' : 'QR Code'}</span>
                    </button>
                  </div>
                  {qrOpen && <PixQrPreview payload={t.brCodePayload} />}
                </article>
              );
            })}
          </div>
        </div>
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
    </section>
  );
}
