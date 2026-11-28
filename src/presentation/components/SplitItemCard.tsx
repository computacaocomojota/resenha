import { Check, Globe, Minus, Pencil, Plus, Users, X } from 'lucide-react';
import { createContext, use, useState, type ReactNode } from 'react';
import type { ItemAllocationMode, ReceiptItem } from '../../domain/receipt/ReceiptItem';
import type { Participant } from '../../domain/session/Participant';
import { Money } from '../../domain/shared/Money';

interface SplitItemCardContextValue {
  receiptId: string;
  item: ReceiptItem;
  participants: readonly Participant[];
}

const SplitItemCardContext = createContext<SplitItemCardContextValue | null>(null);

function useSplitItemCard(): SplitItemCardContextValue {
  const ctx = use(SplitItemCardContext);
  if (!ctx) throw new Error('SplitItemCard subcomponents must live inside SplitItemCard.Root');
  return ctx;
}

function Root({
  receiptId,
  item,
  participants,
  children,
}: SplitItemCardContextValue & { children: ReactNode }) {
  const fullyAssigned = item.isFullyAssigned();

  return (
    <SplitItemCardContext value={{ receiptId, item, participants }}>
      <article
        className={`rounded-2xl border p-4 transition-colors ${
          fullyAssigned
            ? 'border-[#166534]/25 bg-[#FFFDF9]'
            : 'border-[#D94E28]/35 bg-[#FFFDF9] shadow-[0_2px_10px_rgba(217,78,40,0.06)]'
        }`}
      >
        {children}
      </article>
    </SplitItemCardContext>
  );
}

function Header({
  onUpdateItem,
  onChangeAllocationMode,
}: {
  onUpdateItem?: (
    receiptId: string,
    itemId: string,
    patch: { description?: string; quantity?: number; totalReais?: number },
  ) => void;
  onChangeAllocationMode?: (
    receiptId: string,
    itemId: string,
    mode: ItemAllocationMode,
  ) => void;
}) {
  const { receiptId, item } = useSplitItemCard();
  const [editing, setEditing] = useState(false);
  const [draftDesc, setDraftDesc] = useState(item.description);
  const [draftPrice, setDraftPrice] = useState(
    (item.totalPrice.cents / 100).toFixed(2).replace('.', ','),
  );

  const shares = item.computeShares();
  const assignedCount = shares.size;
  const qtyLabel = Number.isInteger(item.quantity)
    ? String(item.quantity)
    : item.quantity.toFixed(3).replace('.', ',');
  const totalClaimed = item.totalClaimedQuantity();
  const remaining = item.remainingQuantity();

  const saveEdit = () => {
    if (!onUpdateItem) return;
    const parsed = Money.parse(draftPrice);
    onUpdateItem(receiptId, item.id, {
      description: draftDesc.trim() || item.description,
      totalReais: parsed ? parsed.reais : item.totalPrice.reais,
    });
    setEditing(false);
  };

  if (editing) {
    return (
      <div className="space-y-2 rounded-xl border border-[#D94E28]/30 bg-[#FAF7F2] p-3">
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            aria-label={`Editar descrição de ${item.description}`}
            value={draftDesc}
            onChange={(e) => setDraftDesc(e.target.value)}
            className="min-h-[38px] min-w-[150px] flex-1 rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-xs font-semibold text-[#1F1C18]"
          />
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Editar valor de ${item.description}`}
            value={draftPrice}
            onChange={(e) => setDraftPrice(e.target.value)}
            className="min-h-[38px] w-24 rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-right text-xs font-bold text-[#1F1C18] tabular-money"
          />
        </div>
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#EFE9DF] bg-[#FFFDF9] px-2.5 text-xs font-semibold text-[#6B6258]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancelar</span>
          </button>
          <button
            type="button"
            onClick={saveEdit}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#166534] px-3 text-xs font-semibold text-[#FFFDF9]"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Salvar</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-md bg-[#EFE9DF] px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#6B6258] tabular-money">
              {qtyLabel} {item.unit}
            </span>

            {item.isCommon && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#166534]/12 px-2 py-0.5 text-[11px] font-semibold text-[#166534]">
                <Globe className="h-3 w-3" aria-hidden="true" />
                <span>Comum de todos</span>
              </span>
            )}

            {!item.isAssigned() ? (
              <span className="inline-flex items-center rounded-md bg-[#D94E28]/12 px-2 py-0.5 text-[11px] font-semibold text-[#A33112]">
                Sem dono
              </span>
            ) : item.allocationMode === 'by_quantity' ? (
              <span
                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-money ${
                  remaining <= 0
                    ? 'bg-[#166534]/12 text-[#166534]'
                    : 'bg-[#FEF3C7] text-[#78350F]'
                }`}
              >
                {totalClaimed}/{item.maxQuantityLimit} {item.unit}
                {remaining > 0 ? ` · falta ${remaining}` : ' · completo'}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-md bg-[#166534]/12 px-2 py-0.5 text-[11px] font-semibold text-[#166534]">
                Total dividido ({assignedCount} {assignedCount === 1 ? 'consumidor' : 'consumidores'})
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-sm font-semibold leading-snug text-[#1F1C18] break-words">
            {item.description}
          </h3>
        </div>

        <div className="flex shrink-0 items-start gap-2">
          <div className="text-right">
            <p className="font-display text-base font-bold text-[#1F1C18] tabular-money">
              {item.totalPrice.formatBrl()}
            </p>
            {item.quantity > 1 && (
              <p className="text-[11px] text-[#6B6258] tabular-money">
                {item.unitPrice.formatBrl()}/{item.unit}
              </p>
            )}
          </div>
          {onUpdateItem && (
            <button
              type="button"
              onClick={() => {
                setDraftDesc(item.description);
                setDraftPrice((item.totalPrice.cents / 100).toFixed(2).replace('.', ','));
                setEditing(true);
              }}
              aria-label={`Editar ${item.description}`}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6B6258] hover:bg-[#EFE9DF] hover:text-[#1F1C18]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Seletor da estratégia de divisão do item */}
      {onChangeAllocationMode && (
        <div
          className="grid grid-cols-2 gap-1 rounded-xl bg-[#FAF7F2] p-1"
          role="group"
          aria-label={`Modo de divisão de ${item.description}`}
        >
          <button
            type="button"
            onClick={() => onChangeAllocationMode(receiptId, item.id, 'by_consumers')}
            aria-pressed={item.allocationMode === 'by_consumers'}
            className={`min-h-[32px] rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
              item.allocationMode === 'by_consumers'
                ? 'bg-[#FFFDF9] text-[#1F1C18] shadow-xs'
                : 'text-[#6B6258] hover:text-[#1F1C18]'
            }`}
          >
            Quem consumiu (total)
          </button>
          <button
            type="button"
            onClick={() => onChangeAllocationMode(receiptId, item.id, 'by_quantity')}
            aria-pressed={item.allocationMode === 'by_quantity'}
            className={`min-h-[32px] rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
              item.allocationMode === 'by_quantity'
                ? 'bg-[#FFFDF9] text-[#1F1C18] shadow-xs'
                : 'text-[#6B6258] hover:text-[#1F1C18]'
            }`}
          >
            Por qtd (até {qtyLabel} {item.unit})
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Explicit variant for "Cada pessoa escolhe o que consumiu" (Self-Select Mode).
 */
function SelfSelectControl({
  activeParticipant,
  onToggle,
  onSetWeight,
  onSplitAll,
  onChangeAllocationMode,
}: {
  activeParticipant: Participant;
  onToggle: (receiptId: string, itemId: string, participantId: string) => void;
  onSetWeight: (receiptId: string, itemId: string, participantId: string, weight: number) => void;
  onSplitAll: (receiptId: string, itemId: string) => void;
  onChangeAllocationMode?: (receiptId: string, itemId: string, mode: ItemAllocationMode) => void;
}) {
  const { receiptId, item, participants } = useSplitItemCard();
  const isSelected = item.isClaimedBy(activeParticipant.id);
  const weight = item.getClaimWeight(activeParticipant.id);
  const shares = item.computeShares();
  const myShare = shares.get(activeParticipant.id);
  const isQtyMode = item.allocationMode === 'by_quantity';
  const remaining = item.remainingQuantity();
  const canSelect = isSelected || !isQtyMode || remaining > 0;
  const canIncrement = !isQtyMode || remaining >= 1;

  if (item.isCommon) {
    return (
      <div className="mt-3 space-y-2.5 border-t border-[#EFE9DF] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#166534]/20 bg-[#166534]/8 px-3 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-[#166534]">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {isSelected
                ? `Item comum de todos — já incluído para ${activeParticipant.name} (${myShare?.formatBrl()})`
                : `Item comum de todos (${participants.length} participantes)`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onToggle(receiptId, item.id, activeParticipant.id)}
            className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg border border-[#166534]/25 bg-[#FFFDF9] px-2.5 py-1 text-xs font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            {isSelected ? 'Não consumi' : `Incluir ${activeParticipant.name}`}
          </button>
        </div>

        {shares.size > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {participants
              .filter((p) => shares.has(p.id))
              .map((p) => (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${p.colorStyle.bg} ${p.colorStyle.text} ${p.colorStyle.border}`}
                >
                  <span>{p.name}</span>
                  <span className="tabular-money opacity-85">{shares.get(p.id)?.formatBrl()}</span>
                </span>
              ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2.5 border-t border-[#EFE9DF] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={!canSelect}
          onClick={() => onToggle(receiptId, item.id, activeParticipant.id)}
          aria-pressed={isSelected}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
            isSelected
              ? 'bg-[#166534] text-[#FFFDF9] hover:bg-[#14532D]'
              : 'border border-[#1F1C18]/18 bg-[#FAF7F2] text-[#1F1C18] hover:bg-[#EFE9DF]'
          }`}
        >
          {isSelected ? (
            <>
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {activeParticipant.name} entrou ({myShare?.formatBrl()})
              </span>
            </>
          ) : !canSelect ? (
            <span>Limite de {item.maxQuantityLimit} {item.unit} atingido</span>
          ) : (
            <span>Eu consumi ({activeParticipant.name})</span>
          )}
        </button>

        {isSelected && (
          <div
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-1.5"
            aria-label={`Quantidade ou peso de ${activeParticipant.name}`}
          >
            <button
              type="button"
              onClick={() =>
                onSetWeight(receiptId, item.id, activeParticipant.id, Math.max(0, weight - 1))
              }
              aria-label={`Diminuir cota de ${activeParticipant.name}`}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#1F1C18] hover:bg-[#EFE9DF]"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-[2.6rem] text-center text-xs font-bold text-[#1F1C18] tabular-money">
              {isQtyMode ? `${weight} ${item.unit}` : `${weight}x`}
            </span>
            <button
              type="button"
              disabled={!canIncrement}
              onClick={() => onSetWeight(receiptId, item.id, activeParticipant.id, weight + 1)}
              aria-label={`Aumentar cota de ${activeParticipant.name}`}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#1F1C18] hover:bg-[#EFE9DF] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onSplitAll(receiptId, item.id)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#6B6258] hover:bg-[#EFE9DF] hover:text-[#1F1C18]"
          title="Dividir igualmente entre toda a galera"
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Todos</span>
        </button>
      </div>

      {isQtyMode && item.isAssigned() && remaining > 0 && onChangeAllocationMode && (
        <button
          type="button"
          onClick={() => onChangeAllocationMode(receiptId, item.id, 'by_consumers')}
          className="w-full rounded-xl border border-[#D94E28]/25 bg-[#D94E28]/6 px-3 py-2 text-left text-[11px] font-semibold text-[#A33112] hover:bg-[#D94E28]/12"
        >
          Restam {remaining} {item.unit} ({item.unassignedAmount().formatBrl()}). Toque para dividir o
          valor total ({item.totalPrice.formatBrl()}) só entre quem já consumiu.
        </button>
      )}

      {shares.size > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {participants
            .filter((p) => shares.has(p.id))
            .map((p) => (
              <span
                key={p.id}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${p.colorStyle.bg} ${p.colorStyle.text} ${p.colorStyle.border}`}
              >
                <span>{p.name}</span>
                <span className="tabular-money opacity-85">{shares.get(p.id)?.formatBrl()}</span>
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

/**
 * Explicit variant for "Modo Administrador separa os itens" (Admin Assign Mode).
 */
function AdminChips({
  onToggle,
  onSetWeight,
  onSplitAll,
  onClear,
  onToggleCommon,
  onChangeAllocationMode,
}: {
  onToggle: (receiptId: string, itemId: string, participantId: string) => void;
  onSetWeight: (receiptId: string, itemId: string, participantId: string, weight: number) => void;
  onSplitAll: (receiptId: string, itemId: string) => void;
  onClear: (receiptId: string, itemId: string) => void;
  onToggleCommon?: (receiptId: string, itemId: string) => void;
  onChangeAllocationMode?: (receiptId: string, itemId: string, mode: ItemAllocationMode) => void;
}) {
  const { receiptId, item, participants } = useSplitItemCard();
  const shares = item.computeShares();
  const isQtyMode = item.allocationMode === 'by_quantity';
  const remaining = item.remainingQuantity();
  const canIncrement = !isQtyMode || remaining >= 1;

  return (
    <div className="mt-3 space-y-2.5 border-t border-[#EFE9DF] pt-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Atribuir ${item.description}`}>
        {participants.map((p) => {
          const active = item.isClaimedBy(p.id);
          const weight = item.getClaimWeight(p.id);
          const share = shares.get(p.id);
          const disabledToAdd = !active && isQtyMode && remaining <= 0;

          return (
            <div key={p.id} className="inline-flex items-center rounded-xl border border-transparent">
              <button
                type="button"
                disabled={disabledToAdd}
                onClick={() => onToggle(receiptId, item.id, p.id)}
                aria-pressed={active}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? `${p.colorStyle.bg} ${p.colorStyle.text} ${p.colorStyle.border}`
                    : 'border-[#EFE9DF] bg-[#FAF7F2] text-[#6B6258] hover:border-[#1F1C18]/25 hover:text-[#1F1C18]'
                }`}
              >
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-[#FFFDF9]"
                  style={{ backgroundColor: active ? p.colorStyle.dot : '#A89F94' }}
                  aria-hidden="true"
                >
                  {p.initials}
                </span>
                <span>{p.name}</span>
                {active && share && (
                  <span className="tabular-money font-bold">· {share.formatBrl()}</span>
                )}
              </button>

              {active && (
                <div className="ml-0.5 inline-flex items-center rounded-lg border border-[#EFE9DF] bg-[#FAF7F2]">
                  {isQtyMode && (
                    <button
                      type="button"
                      onClick={() => onSetWeight(receiptId, item.id, p.id, Math.max(0, weight - 1))}
                      aria-label={`Diminuir quantidade de ${p.name}`}
                      className="inline-flex h-8 w-6 items-center justify-center text-xs font-bold text-[#6B6258] hover:text-[#1F1C18]"
                    >
                      -
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!canIncrement}
                    onClick={() => onSetWeight(receiptId, item.id, p.id, weight + 1)}
                    title={`Aumentar ${isQtyMode ? 'quantidade' : 'cotas'} de ${p.name}`}
                    aria-label={`Aumentar cotas de ${p.name}`}
                    className="inline-flex h-8 items-center px-1.5 text-[11px] font-bold text-[#1F1C18] hover:bg-[#EFE9DF] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    {isQtyMode ? `${weight}+` : `${weight}x+`}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isQtyMode && item.isAssigned() && remaining > 0 && onChangeAllocationMode && (
        <button
          type="button"
          onClick={() => onChangeAllocationMode(receiptId, item.id, 'by_consumers')}
          className="w-full rounded-xl border border-[#D94E28]/25 bg-[#D94E28]/6 px-3 py-2 text-left text-[11px] font-semibold text-[#A33112] hover:bg-[#D94E28]/12"
        >
          Restam {remaining} {item.unit} ({item.unassignedAmount().formatBrl()}). Dividir o total (
          {item.totalPrice.formatBrl()}) só entre quem consumiu.
        </button>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {onToggleCommon && (
            <button
              type="button"
              onClick={() => onToggleCommon(receiptId, item.id)}
              aria-pressed={item.isCommon}
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                item.isCommon
                  ? 'bg-[#166534] text-[#FFFDF9] hover:bg-[#14532D]'
                  : 'border border-[#166534]/30 bg-[#166534]/8 text-[#166534] hover:bg-[#166534]/15'
              }`}
            >
              {item.isCommon ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Comum de todos</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSplitAll(receiptId, item.id)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#EFE9DF]/80 px-2.5 py-1 font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dividir entre todos</span>
          </button>
          {item.isAssigned() && (
            <button
              type="button"
              onClick={() => onClear(receiptId, item.id)}
              className="inline-flex min-h-[36px] items-center rounded-lg px-2 py-1 font-medium text-[#6B6258] hover:bg-[#EFE9DF]/60 hover:text-[#1F1C18]"
            >
              Limpar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export const SplitItemCard = {
  Root,
  Header,
  SelfSelectControl,
  AdminChips,
};
