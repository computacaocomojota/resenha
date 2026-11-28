import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  KeyRound,
  Link2,
  Pencil,
  Plus,
  QrCode,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import { PixKey } from '../../domain/pix/PixKey';
import type { PixReceiver, PixReceiverRule } from '../../domain/pix/PixReceiver';
import type { Participant } from '../../domain/session/Participant';
import type { PixTransferInstruction } from '../../domain/session/SettlementCalculator';
import { Money } from '../../domain/shared/Money';
import { UrlShareCodec } from '../../infrastructure/persistence/SessionRepository';
import { useResenha } from '../context/ResenhaContext';

function PixQrCanvas({ payload }: { payload: string }) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(payload, {
      width: 220,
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
      alt="QR Code Pix para pagamento"
      className="mx-auto h-44 w-44 rounded-xl border border-[#EFE9DF] bg-[#FFFDF9] p-1"
    />
  );
}

function TransferCard({ transfer }: { transfer: PixTransferInstruction }) {
  const {
    actions: { announce },
  } = useResenha();
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(transfer.brCodePayload);
      setCopied(true);
      announce(`Pix Copia e Cola de ${transfer.fromParticipantName} copiado.`);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <article className="rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#6B6258]">
            <span className="text-[#1F1C18]">{transfer.fromParticipantName}</span> paga para{' '}
            <span className="text-[#166534]">{transfer.toReceiverName}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B6258]">
            {transfer.pixKeyTypeLabel}: {transfer.pixKeyFormatted}
          </p>
        </div>

        <p className="font-display text-xl font-extrabold text-[#1F1C18] tabular-money">
          {transfer.amount.formatBrl()}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition-colors ${
            copied
              ? 'bg-[#166534] text-[#FFFDF9]'
              : 'bg-[#1F1C18] text-[#FFFDF9] hover:bg-[#35302A]'
          }`}
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Pix Copia e Cola copiado!</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span>Copiar Pix ({transfer.amount.formatBrl()})</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowQr((v) => !v)}
          aria-expanded={showQr}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3.5 text-xs font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
        >
          <QrCode className="h-4 w-4" aria-hidden="true" />
          <span>{showQr ? 'Ocultar QR' : 'QR Code'}</span>
        </button>
      </div>

      {showQr && (
        <div className="mt-3 border-t border-[#EFE9DF] pt-3 text-center">
          <PixQrCanvas payload={transfer.brCodePayload} />
          <p className="mt-2 text-[11px] text-[#6B6258]">
            Abra o app do seu banco e escaneie ou use o Pix Copia e Cola.
          </p>
        </div>
      )}
    </article>
  );
}

function PixReceiverRow({
  rx,
  totalReceivers,
  participants,
  onUpdate,
  onRemove,
}: {
  rx: PixReceiver;
  totalReceivers: number;
  participants: readonly Participant[];
  onUpdate: (
    receiverId: string,
    patch: {
      name?: string;
      pixKeyRaw?: string;
      city?: string;
      linkedParticipantId?: string;
      rule?: PixReceiverRule;
      percentage?: number;
      fixedReais?: number;
    },
  ) => void;
  onRemove: (receiverId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(rx.name);
  const [draftKey, setDraftKey] = useState(rx.pixKey.raw);
  const [draftCity, setDraftCity] = useState(rx.city);
  const [draftParticipantId, setDraftParticipantId] = useState(rx.linkedParticipantId ?? '');
  const [percentageText, setPercentageText] = useState(String(rx.percentage));
  const [fixedText, setFixedText] = useState(
    (rx.fixedAmount.cents / 100).toFixed(2).replace('.', ','),
  );

  const saveEdit = () => {
    if (!draftName.trim() || !draftKey.trim()) return;
    onUpdate(rx.id, {
      name: draftName.trim(),
      pixKeyRaw: draftKey.trim(),
      city: draftCity.trim() || 'Brasil',
      linkedParticipantId: draftParticipantId || undefined,
    });
    setEditing(false);
  };

  if (editing) {
    return (
      <li className="space-y-2.5 rounded-xl border border-[#D94E28]/35 bg-[#FAF7F2] p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select
            aria-label={`Participante vinculado de ${rx.name}`}
            value={draftParticipantId}
            onChange={(e) => setDraftParticipantId(e.target.value)}
            className="min-h-[38px] rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-xs text-[#1F1C18]"
          >
            <option value="">Recebedor externo</option>
            {participants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            aria-label={`Editar titular de ${rx.name}`}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Nome do titular"
            className="min-h-[38px] rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-xs font-semibold text-[#1F1C18]"
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="text"
            aria-label={`Editar chave Pix de ${rx.name}`}
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value)}
            placeholder="Chave Pix"
            className="min-h-[38px] rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-xs text-[#1F1C18] sm:col-span-2"
          />
          <input
            type="text"
            aria-label={`Editar cidade de ${rx.name}`}
            value={draftCity}
            onChange={(e) => setDraftCity(e.target.value)}
            placeholder="Cidade"
            className="min-h-[38px] rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-xs text-[#1F1C18]"
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-3 text-xs font-semibold text-[#6B6258]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancelar</span>
          </button>
          <button
            type="button"
            onClick={saveEdit}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#166534] px-3 text-xs font-semibold text-[#FFFDF9]"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Salvar</span>
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] p-3">
      <div className="min-w-0">
        <p className="text-sm font-bold text-[#1F1C18]">{rx.name}</p>
        <p className="truncate text-xs text-[#6B6258]">
          {rx.pixKey.typeLabel}: {rx.pixKey.raw} · {rx.city}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {totalReceivers > 1 && (
          <select
            aria-label={`Regra de recebimento de ${rx.name}`}
            value={rx.rule}
            onChange={(e) => onUpdate(rx.id, { rule: e.target.value as PixReceiverRule })}
            className="min-h-[36px] rounded-lg border border-[#1F1C18]/15 bg-[#FFFDF9] px-2 text-xs font-semibold text-[#1F1C18]"
          >
            <option value="by_paid_receipts">Pelas notas pagas</option>
            <option value="equal_share">Dividir igual</option>
            <option value="percentage">Percentual (%)</option>
            <option value="fixed_amount">Valor fixo (R$)</option>
          </select>
        )}

        {totalReceivers > 1 && rx.rule === 'percentage' && (
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Percentual de ${rx.name}`}
            value={percentageText}
            onChange={(e) => {
              setPercentageText(e.target.value);
              const val = Number.parseFloat(e.target.value.replace(',', '.'));
              if (Number.isFinite(val)) {
                onUpdate(rx.id, { percentage: val });
              }
            }}
            className="h-9 w-16 rounded-lg border border-[#1F1C18]/15 bg-[#FFFDF9] px-2 text-center text-xs font-bold tabular-money"
          />
        )}

        {totalReceivers > 1 && rx.rule === 'fixed_amount' && (
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Valor fixo de ${rx.name}`}
            value={fixedText}
            onChange={(e) => {
              setFixedText(e.target.value);
              const parsed = Money.parse(e.target.value);
              if (parsed) {
                onUpdate(rx.id, { fixedReais: parsed.reais });
              }
            }}
            className="h-9 w-24 rounded-lg border border-[#1F1C18]/15 bg-[#FFFDF9] px-2 text-right text-xs font-bold tabular-money"
          />
        )}

        <button
          type="button"
          onClick={() => {
            setDraftName(rx.name);
            setDraftKey(rx.pixKey.raw);
            setDraftCity(rx.city);
            setDraftParticipantId(rx.linkedParticipantId ?? '');
            setEditing(true);
          }}
          aria-label={`Editar chave Pix de ${rx.name}`}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6B6258] hover:bg-[#EFE9DF] hover:text-[#1F1C18]"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onRemove(rx.id)}
          aria-label={`Remover chave Pix de ${rx.name}`}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6B6258] hover:bg-[#D94E28]/10 hover:text-[#D94E28]"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

export function PixCheckoutStep() {
  const {
    state: { session, settlement },
    actions: {
      addPixReceiver,
      updatePixReceiver,
      removePixReceiver,
      generateShareUrl,
      generateAccessCode,
      setStep,
      announce,
    },
    meta: { participants, pixReceivers, shortCode },
  } = useResenha();

  const [selectedParticipantId, setSelectedParticipantId] = useState<string>(
    participants[0]?.id ?? '',
  );
  const [receiverName, setReceiverName] = useState(participants[0]?.name ?? '');
  const [pixKeyRaw, setPixKeyRaw] = useState('');
  const [city, setCity] = useState('Ilheus');
  const [expandedPersonId, setExpandedPersonId] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const detectedKeyType = pixKeyRaw.trim() ? PixKey.fromUserInput(pixKeyRaw).typeLabel : null;

  const handleSelectLinkedParticipant = (pid: string) => {
    setSelectedParticipantId(pid);
    const p = participants.find((item) => item.id === pid);
    if (p) setReceiverName(p.name);
  };

  const handleAddReceiver = (e: FormEvent) => {
    e.preventDefault();
    if (!receiverName.trim() || !pixKeyRaw.trim()) return;
    addPixReceiver({
      name: receiverName.trim(),
      pixKeyRaw: pixKeyRaw.trim(),
      city: city.trim() || 'Brasil',
      linkedParticipantId: selectedParticipantId || undefined,
    });
    setPixKeyRaw('');
    setSelectedParticipantId('');
    setReceiverName('');
  };

  const handleCopySummary = async () => {
    const text = UrlShareCodec.formatWhatsAppSummary(
      session,
      settlement,
      generateAccessCode(),
    );
    await navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    announce('Resumo formatado para WhatsApp copiado.');
    setTimeout(() => setCopiedSummary(false), 2200);
  };

  const handleCopyShareLink = async () => {
    const url = generateShareUrl('summary');
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    announce('Link compartilhável copiado.');
    setTimeout(() => setCopiedLink(false), 2200);
  };

  const handleCopyAccessCode = async () => {
    const code = generateAccessCode();
    await navigator.clipboard.writeText(code);
    setCopiedCode(true);
    announce('Código de acesso do resumo copiado.');
    setTimeout(() => setCopiedCode(false), 2200);
  };

  return (
    <section aria-labelledby="step-pix-heading" className="space-y-6 pb-16">
      <div className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#D94E28]">
          Passo 4 de 4
        </p>
        <h2
          id="step-pix-heading"
          className="font-display text-2xl font-extrabold tracking-tight text-[#1F1C18] sm:text-3xl"
        >
          Chaves Pix e acerto final
        </h2>
        <p className="text-sm leading-relaxed text-[#6B6258]">
          Cadastre ou edite uma ou mais pessoas para receber o Pix. O sistema calcula quem deve para
          quem com QR Code e Pix Copia e Cola prontos.
        </p>
      </div>

      {settlement.totalUnassigned.isPositive() && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#B45309]/30 bg-[#FEF3C7]/70 p-4 text-xs text-[#78350F]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-bold">
              Ainda faltam {settlement.totalUnassigned.formatBrl()} em itens sem dono.
            </p>
            <button
              type="button"
              onClick={() => setStep('split')}
              className="mt-1 font-bold underline"
            >
              Voltar ao rateio para concluir
            </button>
          </div>
        </div>
      )}

      {/* Formulário para adicionar 1 ou mais recebedores Pix */}
      <form
        onSubmit={handleAddReceiver}
        className="space-y-3 rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9] p-4"
      >
        <h3 className="font-display text-base font-bold text-[#1F1C18]">
          Adicionar recebedor Pix ({pixReceivers.length} cadastrado
          {pixReceivers.length === 1 ? '' : 's'})
        </h3>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="pix-participant-link"
              className="block text-xs font-semibold text-[#6B6258]"
            >
              Vincular a um participante (opcional)
            </label>
            <select
              id="pix-participant-link"
              value={selectedParticipantId}
              onChange={(e) => handleSelectLinkedParticipant(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-sm text-[#1F1C18]"
            >
              <option value="">Recebedor externo / outro nome</option>
              {participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pix-receiver-name" className="block text-xs font-semibold text-[#6B6258]">
              Nome do titular do Pix
            </label>
            <input
              id="pix-receiver-name"
              type="text"
              required
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              placeholder="Ex.: João Silva"
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-sm text-[#1F1C18]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between">
              <label htmlFor="pix-key-input" className="block text-xs font-semibold text-[#6B6258]">
                Chave Pix (CPF, Celular, E-mail ou Aleatória)
              </label>
              {detectedKeyType && (
                <span className="text-[11px] font-bold text-[#166534]">{detectedKeyType}</span>
              )}
            </div>
            <input
              id="pix-key-input"
              type="text"
              required
              value={pixKeyRaw}
              onChange={(e) => setPixKeyRaw(e.target.value)}
              placeholder="Ex.: (73) 99999-8888 ou email@..."
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-sm text-[#1F1C18]"
            />
          </div>

          <div>
            <label htmlFor="pix-city-input" className="block text-xs font-semibold text-[#6B6258]">
              Cidade
            </label>
            <input
              id="pix-city-input"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Brasil"
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-sm text-[#1F1C18]"
            />
          </div>
        </div>

        <button
          type="submit"
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1F1C18] px-4 py-2.5 text-sm font-semibold text-[#FFFDF9] hover:bg-[#35302A]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Adicionar chave Pix</span>
        </button>

        {/* Lista de chaves Pix cadastradas (editáveis) */}
        {pixReceivers.length > 0 && (
          <ul className="space-y-2 pt-2">
            {pixReceivers.map((rx) => (
              <PixReceiverRow
                key={rx.id}
                rx={rx}
                totalReceivers={pixReceivers.length}
                participants={participants}
                onUpdate={updatePixReceiver}
                onRemove={removePixReceiver}
              />
            ))}
          </ul>
        )}
      </form>

      {/* Instruções de transferência Pix */}
      {settlement.transfers.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
            Transferências Pix geradas
          </h3>
          <div className="space-y-3">
            {settlement.transfers.map((t) => (
              <TransferCard key={t.id} transfer={t} />
            ))}
          </div>
        </div>
      )}

      {/* Extrato detalhado por pessoa */}
      <div className="space-y-2.5">
        <h3 className="font-display text-lg font-extrabold text-[#1F1C18]">
          Extrato individual ({settlement.totalConsumedAssigned.formatBrl()})
        </h3>
        <div className="divide-y divide-[#EFE9DF] overflow-hidden rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9]">
          {settlement.participantSummaries.map((summary) => {
            const expanded = expandedPersonId === summary.participantId;
            return (
              <div key={summary.participantId}>
                <button
                  type="button"
                  onClick={() => setExpandedPersonId(expanded ? null : summary.participantId)}
                  aria-expanded={expanded}
                  className="flex min-h-[54px] w-full items-center justify-between px-4 py-3 text-left hover:bg-[#FAF7F2]/60"
                >
                  <div>
                    <p className="text-sm font-bold text-[#1F1C18]">{summary.participantName}</p>
                    <p className="text-xs text-[#6B6258]">
                      {summary.itemLines.length} itens
                      {summary.alreadyPaidReceiptsTotal.isPositive() &&
                        ` · Pagou ${summary.alreadyPaidReceiptsTotal.formatBrl()} no caixa`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-extrabold text-[#1F1C18] tabular-money">
                      {summary.consumedTotal.formatBrl()}
                    </span>
                    {expanded ? (
                      <ChevronUp className="h-4 w-4 text-[#6B6258]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[#6B6258]" aria-hidden="true" />
                    )}
                  </div>
                </button>

                {expanded && summary.itemLines.length > 0 && (
                  <ul className="space-y-1 border-t border-[#EFE9DF] bg-[#FAF7F2]/70 px-4 py-3 text-xs">
                    {summary.itemLines.map((line, idx) => (
                      <li
                        key={`${line.receiptId}_${idx}`}
                        className="flex items-center justify-between gap-2 text-[#6B6258]"
                      >
                        <span className="truncate">
                          {line.itemDescription}{' '}
                          <span className="opacity-70">({line.receiptTitle})</span>
                        </span>
                        <span className="shrink-0 font-semibold text-[#1F1C18] tabular-money">
                          {line.share.formatBrl()}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Código e ações de transparência & compartilhamento */}
      <div className="space-y-3 rounded-2xl border border-[#166534]/25 bg-[#FFFDF9] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 font-display text-sm font-bold text-[#1F1C18]">
              <KeyRound className="h-4 w-4 text-[#D94E28]" aria-hidden="true" />
              <span>Código de transparência do resumo</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#6B6258]">
              Código local: <strong className="font-mono text-[#1F1C18]">{shortCode}</strong> ·
              Compartilhe o código ou o link para qualquer amigo conferir cada item.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStep('summary')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#166534]/12 px-3 text-xs font-bold text-[#166534] hover:bg-[#166534]/20"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Abrir resumo transparente</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => void handleCopyAccessCode()}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#1F1C18] px-3 py-2.5 text-xs font-bold text-[#FFFDF9] hover:bg-[#35302A]"
          >
            {copiedCode ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Código copiado!</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Copiar código do resumo</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FAF7F2] px-3 py-2.5 text-xs font-bold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            {copiedLink ? (
              <>
                <Check className="h-4 w-4 text-[#166534]" aria-hidden="true" />
                <span>Link copiado!</span>
              </>
            ) : (
              <>
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>Copiar link do resumo</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#166534] px-3 py-2.5 text-xs font-bold text-[#FFFDF9] hover:bg-[#14532D]"
          >
            {copiedSummary ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Resumo copiado!</span>
              </>
            ) : (
              <>
                <Share2 className="h-4 w-4" aria-hidden="true" />
                <span>Copiar pro WhatsApp</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="pt-2">
        <button
          type="button"
          onClick={() => setStep('split')}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FFFDF9] px-4 py-3 text-sm font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Voltar ao rateio</span>
        </button>
      </div>
    </section>
  );
}
