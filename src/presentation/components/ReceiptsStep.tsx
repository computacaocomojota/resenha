import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  FilePlus2,
  Loader2,
  Plus,
  ReceiptText,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { Receipt } from '../../domain/receipt/Receipt';
import type { ReceiptItem } from '../../domain/receipt/ReceiptItem';
import { Money } from '../../domain/shared/Money';
import { useResenha } from '../context/ResenhaContext';

function formatBrlInput(money: Money): string {
  return (money.cents / 100).toFixed(2).replace('.', ',');
}

function parseFlexibleDecimal(raw: string): number | null {
  const normalized = raw.replace(/\s+/g, '').replace(',', '.');
  const val = Number.parseFloat(normalized);
  return Number.isFinite(val) ? val : null;
}

function EditableReceiptItemRow({
  receiptId,
  item,
  onUpdate,
  onRemove,
}: {
  receiptId: string;
  item: ReceiptItem;
  onUpdate: (
    receiptId: string,
    itemId: string,
    patch: { description?: string; quantity?: number; unit?: string; totalReais?: number },
  ) => void;
  onRemove: (receiptId: string, itemId: string) => void;
}) {
  const [desc, setDesc] = useState(item.description);
  const [qty, setQty] = useState(String(item.quantity).replace('.', ','));
  const [unit, setUnit] = useState(item.unit);
  const [price, setPrice] = useState(formatBrlInput(item.totalPrice));

  useEffect(() => {
    setDesc(item.description);
    setQty(String(item.quantity).replace('.', ','));
    setUnit(item.unit);
    setPrice(formatBrlInput(item.totalPrice));
  }, [item.description, item.quantity, item.unit, item.totalPrice.cents]);

  const commitDesc = () => {
    const trimmed = desc.trim();
    if (trimmed && trimmed !== item.description) {
      onUpdate(receiptId, item.id, { description: trimmed });
    } else if (!trimmed) {
      setDesc(item.description);
    }
  };

  const commitQty = () => {
    const parsed = parseFlexibleDecimal(qty);
    if (parsed && parsed > 0) {
      onUpdate(receiptId, item.id, { quantity: parsed });
    } else {
      setQty(String(item.quantity).replace('.', ','));
    }
  };

  const commitPrice = (raw: string) => {
    if (!raw.trim()) {
      onUpdate(receiptId, item.id, { totalReais: 0 });
      return;
    }
    const parsed = Money.parse(raw);
    if (parsed && parsed.cents >= 0) {
      onUpdate(receiptId, item.id, { totalReais: parsed.reais });
      setPrice(formatBrlInput(parsed));
    } else {
      setPrice(formatBrlInput(item.totalPrice));
    }
  };

  const parsedQty = parseFlexibleDecimal(qty);
  const effectiveQty = parsedQty && parsedQty > 0 ? parsedQty : item.quantity;
  const parsedPrice = Money.parse(price);
  const effectiveTotalCents =
    parsedPrice && parsedPrice.cents >= 0 ? parsedPrice.cents : item.totalPrice.cents;
  const effectiveUnit = unit || item.unit;
  const liveUnitPrice = Money.fromCents(
    Math.round(effectiveTotalCents / (effectiveQty > 0 ? effectiveQty : 1)),
  );
  const needsReview = item.needsReview || item.totalPrice.isZero();

  return (
    <div
      data-needs-review={needsReview ? 'true' : undefined}
      className={`space-y-1.5 px-4 py-2.5 ${needsReview ? 'bg-[#FEF3C7]/45' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
        <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto sm:flex-1">
          <input
            type="text"
            aria-label={`Descrição do item ${item.lineNumber}`}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            onBlur={commitDesc}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitDesc();
              }
            }}
            className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs font-semibold text-[#1F1C18] hover:border-[#EFE9DF] focus:border-[#D94E28] focus:bg-[#FAF7F2]"
          />
          {needsReview && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#92400E] ring-1 ring-[#B45309]/30">
              <AlertTriangle className="h-3 w-3 text-[#B45309]" aria-hidden="true" />
              <span>Conferir</span>
            </span>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:flex-nowrap">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Quantidade de ${item.description}`}
            value={qty}
            onChange={(e) => {
              setQty(e.target.value);
              const parsed = parseFlexibleDecimal(e.target.value);
              if (parsed && parsed > 0) {
                onUpdate(receiptId, item.id, { quantity: parsed });
              }
            }}
            onBlur={commitQty}
            className="min-h-[38px] w-14 rounded-lg border border-[#EFE9DF] bg-[#FAF7F2] px-1.5 py-1 text-center text-xs font-medium text-[#1F1C18] tabular-money"
          />

          <select
            aria-label={`Unidade de ${item.description}`}
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              onUpdate(receiptId, item.id, { unit: e.target.value });
            }}
            className="min-h-[38px] rounded-lg border border-[#EFE9DF] bg-[#FAF7F2] px-1.5 text-[11px] font-semibold text-[#6B6258]"
          >
            {!['UN', 'KG', 'CX', 'L', 'PCT'].includes(unit) && (
              <option value={unit}>{unit}</option>
            )}
            <option value="UN">UN</option>
            <option value="KG">KG</option>
            <option value="CX">CX</option>
            <option value="L">L</option>
            <option value="PCT">PCT</option>
          </select>

          <div className="relative">
            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-[#6B6258]">
              R$
            </span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={`Valor total de ${item.description}`}
              value={price}
              onChange={(e) => {
                setPrice(e.target.value);
                const parsed = Money.parse(e.target.value);
                if (parsed && parsed.cents >= 0) {
                  onUpdate(receiptId, item.id, { totalReais: parsed.reais });
                }
              }}
              onBlur={(e) => commitPrice(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPrice(price);
                }
              }}
              className={`min-h-[38px] w-24 rounded-lg border pl-6 pr-2 py-1 text-right text-xs font-bold text-[#1F1C18] tabular-money ${
                needsReview
                  ? 'border-[#B45309] bg-[#FFFDF9]'
                  : 'border-[#EFE9DF] bg-[#FAF7F2]'
              }`}
            />
          </div>

          <button
            type="button"
            onClick={() => onRemove(receiptId, item.id)}
            aria-label={`Remover ${item.description}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#6B6258] hover:bg-[#D94E28]/10 hover:text-[#D94E28]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] text-[#6B6258]">
        <span className="tabular-money">
          Preço unitário:{' '}
          <strong className="font-semibold text-[#1F1C18]">
            {liveUnitPrice.formatBrl()}/{effectiveUnit}
          </strong>
        </span>
      </div>
    </div>
  );
}

function ReceiptEditorCard({ receipt }: { receipt: Receipt }) {
  const {
    actions: { removeReceipt, updateReceiptMeta, addManualItem, updateItem, removeItem },
    meta: { participants },
  } = useResenha();

  const [newDesc, setNewDesc] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [newUnit, setNewUnit] = useState('UN');
  const [newTotal, setNewTotal] = useState('');
  const [extraFeeText, setExtraFeeText] = useState(
    receipt.extraFee.isPositive() ? formatBrlInput(receipt.extraFee) : '',
  );
  const [discountText, setDiscountText] = useState(
    receipt.discount.isPositive() ? formatBrlInput(receipt.discount) : '',
  );
  const [showRawOcr, setShowRawOcr] = useState(false);

  const discrepancy = receipt.discrepancy();
  const hasDiscrepancy = !discrepancy.isZero() && Math.abs(discrepancy.cents) > 10;
  const itemsToReviewCount = receipt.items.filter(
    (item) => item.needsReview || item.totalPrice.isZero(),
  ).length;

  const handleAddItem = () => {
    const parsedPrice = Money.parse(newTotal);
    const parsedQty = parseFlexibleDecimal(newQty) ?? 1;
    if (!newDesc.trim() || !parsedPrice || !parsedPrice.isPositive()) return;

    addManualItem(receipt.id, {
      description: newDesc.trim(),
      quantity: parsedQty > 0 ? parsedQty : 1,
      unit: newUnit,
      totalReais: parsedPrice.reais,
    });
    setNewDesc('');
    setNewQty('1');
    setNewUnit('UN');
    setNewTotal('');
  };

  return (
    <article className="overflow-hidden rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9]">
      {/* Cabeçalho estilo cupom */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-[#1F1C18]/15 bg-[#FAF7F2]/70 p-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {receipt.thumbnailDataUrl ? (
            <img
              src={receipt.thumbnailDataUrl}
              alt={`Prévia da nota ${receipt.storeName}`}
              className="h-16 w-12 shrink-0 rounded-lg border border-[#1F1C18]/15 object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#EFE9DF] text-[#6B6258]">
              <ReceiptText className="h-5 w-5" aria-hidden="true" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <input
              type="text"
              aria-label="Nome do estabelecimento ou nota"
              value={receipt.storeName}
              onChange={(e) => updateReceiptMeta(receipt.id, { storeName: e.target.value })}
              onBlur={(e) => {
                if (!e.target.value.trim()) {
                  updateReceiptMeta(receipt.id, { storeName: 'Nota Fiscal' });
                }
              }}
              className="min-h-[36px] w-full rounded-lg border border-transparent bg-transparent px-1 font-display text-base font-bold text-[#1F1C18] hover:border-[#EFE9DF] focus:border-[#D94E28] focus:bg-[#FFFDF9]"
            />
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-[#6B6258]">
              <span>{receipt.items.length} itens</span>
              {itemsToReviewCount > 0 && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-bold text-[#92400E] ring-1 ring-[#B45309]/25"
                >
                  <AlertTriangle className="h-3 w-3 text-[#B45309]" aria-hidden="true" />
                  <span>
                    {itemsToReviewCount === 1
                      ? '1 item para conferir'
                      : `${itemsToReviewCount} itens para conferir`}
                  </span>
                </span>
              )}
              {receipt.issuedAt && <span>Data: {receipt.issuedAt}</span>}
              {receipt.accessKey44 && (
                <span className="truncate font-mono text-[11px]" title={receipt.accessKey44}>
                  NFC-e …{receipt.accessKey44.slice(-8)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6258]">
              Total calculado
            </p>
            <p className="font-display text-lg font-extrabold text-[#1F1C18] tabular-money">
              {receipt.grandTotal().formatBrl()}
            </p>
          </div>
          <button
            type="button"
            onClick={() => removeReceipt(receipt.id)}
            aria-label={`Excluir nota ${receipt.storeName}`}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#6B6258] hover:bg-[#D94E28]/10 hover:text-[#D94E28]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Quem pagou essa nota + Taxas/Descontos */}
      <div className="grid grid-cols-1 gap-3 border-b border-[#EFE9DF] px-4 py-3 sm:grid-cols-3">
        <div>
          <label
            htmlFor={`paid-by-${receipt.id}`}
            className="block text-[11px] font-semibold uppercase tracking-wide text-[#6B6258]"
          >
            Quem pagou no caixa?
          </label>
          <select
            id={`paid-by-${receipt.id}`}
            value={receipt.paidByParticipantId ?? ''}
            onChange={(e) =>
              updateReceiptMeta(receipt.id, {
                paidByParticipantId: e.target.value || undefined,
              })
            }
            className="mt-1 min-h-[40px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-2.5 text-xs font-semibold text-[#1F1C18]"
          >
            <option value="">Definir no Pix final</option>
            {participants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={`extra-${receipt.id}`}
            className="block text-[11px] font-semibold uppercase tracking-wide text-[#6B6258]"
          >
            Taxa / Frete (R$)
          </label>
          <input
            id={`extra-${receipt.id}`}
            type="text"
            inputMode="decimal"
            value={extraFeeText}
            onChange={(e) => {
              setExtraFeeText(e.target.value);
              const parsed = e.target.value.trim() ? Money.parse(e.target.value) : Money.zero();
              if (parsed) {
                updateReceiptMeta(receipt.id, { extraFeeReais: parsed.reais });
              }
            }}
            placeholder="0,00"
            className="mt-1 min-h-[40px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-xs font-semibold text-[#1F1C18] tabular-money"
          />
        </div>

        <div>
          <label
            htmlFor={`discount-${receipt.id}`}
            className="block text-[11px] font-semibold uppercase tracking-wide text-[#6B6258]"
          >
            Desconto (R$)
          </label>
          <input
            id={`discount-${receipt.id}`}
            type="text"
            inputMode="decimal"
            value={discountText}
            onChange={(e) => {
              setDiscountText(e.target.value);
              const parsed = e.target.value.trim() ? Money.parse(e.target.value) : Money.zero();
              if (parsed) {
                updateReceiptMeta(receipt.id, { discountReais: parsed.reais });
              }
            }}
            placeholder="0,00"
            className="mt-1 min-h-[40px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 text-xs font-semibold text-[#1F1C18] tabular-money"
          />
        </div>
      </div>

      {/* Aviso de divergência com o total impresso */}
      {hasDiscrepancy && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#B45309]/20 bg-[#FEF3C7]/60 px-4 py-2.5 text-xs text-[#78350F]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
            <div>
              <span className="font-semibold">
                Total lido na nota: {receipt.declaredTotal.formatBrl()}.
              </span>{' '}
              Diferença de {discrepancy.abs().formatBrl()} para a soma dos itens — edite ou
              adicione algum item abaixo.
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              updateReceiptMeta(receipt.id, { declaredTotalReais: receipt.grandTotal().reais })
            }
            className="rounded-lg bg-[#78350F]/10 px-2.5 py-1 text-[11px] font-bold text-[#78350F] hover:bg-[#78350F]/20"
          >
            Ajustar total para {receipt.grandTotal().formatBrl()}
          </button>
        </div>
      )}

      {/* Lista editável de itens */}
      <div className="divide-y divide-[#EFE9DF]">
        {receipt.items.map((item) => (
          <EditableReceiptItemRow
            key={item.id}
            receiptId={receipt.id}
            item={item}
            onUpdate={updateItem}
            onRemove={removeItem}
          />
        ))}
      </div>

      {/* Adicionar item manual na nota */}
      <div className="flex flex-wrap items-center gap-2 border-t border-[#EFE9DF] bg-[#FAF7F2]/50 p-3">
        <input
          type="text"
          value={newDesc}
          onChange={(e) => setNewDesc(e.target.value)}
          placeholder="Adicionar item faltante..."
          aria-label="Descrição do novo item"
          className="min-h-[40px] min-w-[140px] flex-1 rounded-xl border border-[#EFE9DF] bg-[#FFFDF9] px-3 text-xs text-[#1F1C18]"
        />
        <input
          type="text"
          inputMode="decimal"
          value={newQty}
          onChange={(e) => setNewQty(e.target.value)}
          aria-label="Quantidade do novo item"
          placeholder="Qtd"
          className="min-h-[40px] w-14 rounded-xl border border-[#EFE9DF] bg-[#FFFDF9] px-2 text-center text-xs tabular-money"
        />
        <select
          aria-label="Unidade do novo item"
          value={newUnit}
          onChange={(e) => setNewUnit(e.target.value)}
          className="min-h-[40px] rounded-xl border border-[#EFE9DF] bg-[#FFFDF9] px-2 text-xs font-semibold text-[#6B6258]"
        >
          <option value="UN">UN</option>
          <option value="KG">KG</option>
          <option value="CX">CX</option>
          <option value="L">L</option>
          <option value="PCT">PCT</option>
        </select>
        <input
          type="text"
          inputMode="decimal"
          value={newTotal}
          onChange={(e) => setNewTotal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddItem();
            }
          }}
          aria-label="Valor em reais do novo item"
          placeholder="R$ 0,00"
          className="min-h-[40px] w-24 rounded-xl border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-right text-xs tabular-money"
        />
        <button
          type="button"
          onClick={handleAddItem}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#1F1C18] px-3.5 text-xs font-semibold text-[#FFFDF9] hover:bg-[#35302A]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Item</span>
        </button>
      </div>

      {receipt.rawOcrText && (
        <div className="border-t border-[#EFE9DF] px-4 py-2">
          <button
            type="button"
            onClick={() => setShowRawOcr((v) => !v)}
            className="text-[11px] font-semibold text-[#6B6258] hover:text-[#1F1C18]"
          >
            {showRawOcr ? 'Ocultar texto bruto do OCR' : 'Ver texto bruto reconhecido (OCR)'}
          </button>
          {showRawOcr && (
            <pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-[#FAF7F2] p-3 font-mono text-[11px] leading-relaxed text-[#6B6258]">
              {receipt.rawOcrText}
            </pre>
          )}
        </div>
      )}
    </article>
  );
}

export function ReceiptsStep() {
  const {
    state: { scanTasks },
    actions: { uploadReceiptFiles, loadSampleReceipts, addManualReceipt, setStep },
    meta: { receipts, isScanning },
  } = useResenha();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 0) {
      void uploadReceiptFiles(e.dataTransfer.files);
    }
  };

  const totalItems = receipts.reduce((acc, r) => acc + r.items.length, 0);

  return (
    <section aria-labelledby="step-receipts-heading" className="space-y-6">
      <div className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#D94E28]">
          Passo 2 de 4
        </p>
        <h2
          id="step-receipts-heading"
          className="font-display text-2xl font-extrabold tracking-tight text-[#1F1C18] sm:text-3xl"
        >
          Suba as fotos das notas fiscais
        </h2>
        <p className="text-sm leading-relaxed text-[#6B6258]">
          O sistema recorta o papel da nota, lê o QR Code e extrai os produtos. Você pode editar
          qualquer nome, quantidade, unidade ou valor livremente.
        </p>
      </div>

      {/* Área de Upload Mobile First */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
          dragging ? 'border-[#D94E28] bg-[#D94E28]/8' : 'border-[#1F1C18]/20 bg-[#FFFDF9]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            if (e.target.files) {
              void uploadReceiptFiles(e.target.files);
              e.target.value = '';
            }
          }}
          className="sr-only"
          id="receipt-file-input"
        />

        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D94E28]/12 text-[#D94E28]">
          <Camera className="h-6 w-6" aria-hidden="true" />
        </div>

        <p className="mt-3 font-display text-base font-bold text-[#1F1C18]">
          Fotografar ou escolher notas da galeria
        </p>
        <p className="mt-1 text-xs text-[#6B6258]">
          Suporta várias fotos de uma vez (JPG, PNG, WEBP).
        </p>

        <div className="mt-4 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#1F1C18] px-5 py-2.5 text-sm font-semibold text-[#FFFDF9] hover:bg-[#35302A]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Selecionar fotos</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => void loadSampleReceipts()}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#D94E28]/40 bg-[#D94E28]/8 px-4 py-2.5 text-sm font-semibold text-[#A33112] hover:bg-[#D94E28]/15 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Carregar as 3 notas da pasta</span>
          </button>

          <button
            type="button"
            onClick={() => addManualReceipt(`Nota Manual ${receipts.length + 1}`)}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-4 py-2.5 text-sm font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            <span>Nota manual</span>
          </button>
        </div>
      </div>

      {/* Progresso do OCR */}
      {scanTasks.length > 0 && (
        <ul className="space-y-2" aria-label="Status da leitura das notas">
          {scanTasks.map((task) => (
            <li
              key={task.id}
              className="rounded-xl border border-[#1F1C18]/10 bg-[#FFFDF9] px-4 py-3"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="truncate text-[#1F1C18]">{task.fileName}</span>
                <span className="inline-flex items-center gap-1.5 text-[#6B6258]">
                  {task.error ? (
                    <span className="text-[#A33112]">{task.error}</span>
                  ) : task.progress < 1 ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D94E28]" aria-hidden="true" />
                      <span>{task.message}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#166534]" aria-hidden="true" />
                      <span className="text-[#166534]">{task.message}</span>
                    </>
                  )}
                </span>
              </div>
              {task.progress < 1 && !task.error && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EFE9DF]">
                  <div
                    className="h-full rounded-full bg-[#D94E28] transition-[width] duration-200"
                    style={{ width: `${Math.round(task.progress * 100)}%` }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Notas carregadas */}
      {receipts.length > 0 && (
        <div className="space-y-4">
          {receipts.map((receipt) => (
            <ReceiptEditorCard key={receipt.id} receipt={receipt} />
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={() => setStep('participants')}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FFFDF9] px-4 py-3 text-sm font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Galera</span>
        </button>

        <button
          type="button"
          onClick={() => setStep('split')}
          disabled={totalItems === 0 || isScanning}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#D94E28] px-6 py-3 text-sm font-bold text-[#FFFDF9] hover:bg-[#B43B19] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Dividir {totalItems} itens</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
