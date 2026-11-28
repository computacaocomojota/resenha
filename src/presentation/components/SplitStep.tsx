import {
  ArrowLeft,
  ArrowRight,
  Check,
  Crown,
  Globe,
  Share2,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useState } from 'react';
import type { ReceiptItem } from '../../domain/receipt/ReceiptItem';
import { useResenha } from '../context/ResenhaContext';
import { SplitItemCard } from './SplitItemCard';

export function SplitStep() {
  const {
    state: { session, settlement },
    actions: {
      setMode,
      setActiveParticipant,
      updateItem,
      toggleItemParticipant,
      setItemParticipantWeight,
      setItemAllocationMode,
      assignItemEquallyToAll,
      toggleItemCommon,
      clearItemClaims,
      assignAllUnassignedEqually,
      createShortShareLink,
      setStep,
    },
    meta: { participants, receipts },
  } = useResenha();

  const [filter, setFilter] = useState<'all' | 'unassigned' | 'common'>('all');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [creatingInvite, setCreatingInvite] = useState(false);

  const activeParticipant =
    participants.find((p) => p.id === session.activeParticipantId) ?? participants[0];

  const totalItemsCount = receipts.reduce((acc, r) => acc + r.items.length, 0);
  const unassignedCount = receipts.reduce(
    (acc, r) => acc + r.items.filter((i) => !i.isFullyAssigned()).length,
    0,
  );
  const commonCount = receipts.reduce(
    (acc, r) => acc + r.items.filter((i) => i.isCommon).length,
    0,
  );

  async function handleShareForFriends() {
    setCreatingInvite(true);
    try {
      const result = await createShortShareLink('edit');
      await navigator.clipboard?.writeText(result.url).catch(() => undefined);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2500);
    } finally {
      setCreatingInvite(false);
    }
  }

  function renderItemCard(receiptId: string, item: ReceiptItem) {
    return (
      <SplitItemCard.Root
        key={item.id}
        receiptId={receiptId}
        item={item}
        participants={participants}
      >
        <SplitItemCard.Header
          onUpdateItem={updateItem}
          onChangeAllocationMode={setItemAllocationMode}
        />
        {session.mode === 'self_select' && activeParticipant ? (
          <SplitItemCard.SelfSelectControl
            activeParticipant={activeParticipant}
            onToggle={toggleItemParticipant}
            onSetWeight={setItemParticipantWeight}
            onSplitAll={assignItemEquallyToAll}
            onChangeAllocationMode={setItemAllocationMode}
          />
        ) : (
          <SplitItemCard.AdminChips
            onToggle={toggleItemParticipant}
            onSetWeight={setItemParticipantWeight}
            onSplitAll={assignItemEquallyToAll}
            onClear={clearItemClaims}
            onToggleCommon={toggleItemCommon}
            onChangeAllocationMode={setItemAllocationMode}
          />
        )}
      </SplitItemCard.Root>
    );
  }

  return (
    <section aria-labelledby="step-split-heading" className="space-y-5 pb-16">
      <div className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#D94E28]">
          Passo 3 de 4
        </p>
        <h2
          id="step-split-heading"
          className="font-display text-2xl font-extrabold tracking-tight text-[#1F1C18] sm:text-3xl"
        >
          Quem vai pagar o quê?
        </h2>
      </div>

      {/* Alternador de modo + filtro */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#1F1C18]/10 bg-[#FFFDF9] p-2">
        <div className="flex flex-1 gap-1.5" role="group" aria-label="Modo de distribuição">
          <button
            type="button"
            onClick={() => setMode('self_select')}
            aria-pressed={session.mode === 'self_select'}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors ${
              session.mode === 'self_select'
                ? 'bg-[#1F1C18] text-[#FFFDF9]'
                : 'text-[#6B6258] hover:bg-[#FAF7F2]'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cada um escolhe</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('admin_assign')}
            aria-pressed={session.mode === 'admin_assign'}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors ${
              session.mode === 'admin_assign'
                ? 'bg-[#1F1C18] text-[#FFFDF9]'
                : 'text-[#6B6258] hover:bg-[#FAF7F2]'
            }`}
          >
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Admin separa</span>
          </button>
        </div>
      </div>

      {/* Dica do Admin + link para a galera escolher o restante */}
      {session.mode === 'admin_assign' && participants.length > 0 && totalItemsCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#166534]/20 bg-[#166534]/6 px-3.5 py-2.5">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-[#1F1C18]">
            Marque <strong className="text-[#166534]">Comum de todos</strong> no que a galera dividiu por igual e envie o link para cada um escolher o que consumiu.
          </p>
          <button
            type="button"
            disabled={creatingInvite}
            onClick={handleShareForFriends}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#166534] px-3 text-xs font-bold text-[#FFFDF9] hover:bg-[#14532D] disabled:opacity-60"
          >
            {copiedInvite ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Link copiado!</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{creatingInvite ? 'Gerando...' : 'Enviar link pra galera escolher'}</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Seletor de participante ativo no modo "Cada um escolhe" */}
      {session.mode === 'self_select' && participants.length > 0 && (
        <div className="rounded-2xl border border-[#D94E28]/25 bg-[#FFFDF9] p-3.5">
          <p className="text-xs font-semibold text-[#6B6258]">
            Quem está escolhendo os itens agora?
          </p>
          <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {participants.map((p) => {
              const isActive = activeParticipant?.id === p.id;
              const summary = settlement.participantSummaries.find(
                (s) => s.participantId === p.id,
              );
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveParticipant(p.id)}
                  aria-pressed={isActive}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                    isActive
                      ? 'border-[#D94E28] bg-[#D94E28] text-[#FFFDF9]'
                      : 'border-[#EFE9DF] bg-[#FAF7F2] text-[#1F1C18] hover:bg-[#EFE9DF]'
                  }`}
                >
                  <span>{p.name}</span>
                  <span className="tabular-money opacity-90">
                    {summary?.consumedTotal.formatBrl() ?? 'R$ 0,00'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Barra de progresso do rateio e atalhos */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold ${
              filter === 'all'
                ? 'bg-[#EFE9DF] text-[#1F1C18]'
                : 'text-[#6B6258] hover:bg-[#EFE9DF]/50'
            }`}
          >
            Todos ({totalItemsCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unassigned')}
            className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold ${
              filter === 'unassigned'
                ? 'bg-[#D94E28]/15 text-[#A33112]'
                : 'text-[#6B6258] hover:bg-[#EFE9DF]/50'
            }`}
          >
            Faltam dividir ({unassignedCount})
          </button>
          {commonCount > 0 && (
            <button
              type="button"
              onClick={() => setFilter('common')}
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 text-xs font-semibold ${
                filter === 'common'
                  ? 'bg-[#166534]/15 text-[#166534]'
                  : 'text-[#6B6258] hover:bg-[#EFE9DF]/50'
              }`}
            >
              <Globe className="h-3 w-3" aria-hidden="true" />
              <span>Comuns ({commonCount})</span>
            </button>
          )}
        </div>

        {unassignedCount > 0 && participants.length > 0 && (
          <button
            type="button"
            onClick={assignAllUnassignedEqually}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#166534]/30 bg-[#166534]/10 px-3 text-xs font-bold text-[#166534] hover:bg-[#166534]/18"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dividir restantes igual ({settlement.totalUnassigned.formatBrl()})</span>
          </button>
        )}
      </div>

      {/* Lista de itens agrupada por nota */}
      <div className="space-y-6">
        {receipts.map((receipt) => {
          const visibleItems =
            filter === 'unassigned'
              ? receipt.items.filter((i) => !i.isFullyAssigned())
              : filter === 'common'
                ? receipt.items.filter((i) => i.isCommon)
                : receipt.items;

          if (visibleItems.length === 0) return null;

          const selectableItems =
            session.mode === 'self_select' && filter === 'all'
              ? visibleItems.filter((i) => !i.isCommon)
              : visibleItems;
          const commonItems =
            session.mode === 'self_select' && filter === 'all'
              ? visibleItems.filter((i) => i.isCommon)
              : [];

          return (
            <div key={receipt.id} className="space-y-2.5">
              <div className="flex items-baseline justify-between px-1">
                <h3 className="font-display text-base font-bold text-[#1F1C18]">
                  {receipt.storeName}
                </h3>
                <span className="text-xs font-semibold text-[#6B6258] tabular-money">
                  Nota: {receipt.grandTotal().formatBrl()}
                </span>
              </div>

              {selectableItems.length > 0 && (
                <div className="space-y-2.5">
                  {session.mode === 'self_select' && commonItems.length > 0 && (
                    <p className="px-1 text-xs font-bold uppercase tracking-[0.08em] text-[#6B6258]">
                      Escolha o que você consumiu ({selectableItems.length})
                    </p>
                  )}
                  {selectableItems.map((item) => renderItemCard(receipt.id, item))}
                </div>
              )}

              {commonItems.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <p className="flex items-center gap-1.5 px-1 text-xs font-bold uppercase tracking-[0.08em] text-[#166534]">
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Itens comuns de todos (já divididos · {commonItems.length})</span>
                  </p>
                  {commonItems.map((item) => renderItemCard(receipt.id, item))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Resumo parcial por pessoa */}
      <div className="rounded-2xl border border-[#1F1C18]/12 bg-[#FFFDF9] p-4">
        <h3 className="font-display text-sm font-bold text-[#1F1C18]">
          Parcial por pessoa
        </h3>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {settlement.participantSummaries.map((s) => (
            <div
              key={s.participantId}
              className="rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 py-2"
            >
              <p className="truncate text-xs font-semibold text-[#6B6258]">{s.participantName}</p>
              <p className="font-display text-base font-extrabold text-[#1F1C18] tabular-money">
                {s.consumedTotal.formatBrl()}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={() => setStep('receipts')}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#1F1C18]/15 bg-[#FFFDF9] px-4 py-3 text-sm font-semibold text-[#1F1C18] hover:bg-[#EFE9DF]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Notas</span>
        </button>

        <button
          type="button"
          onClick={() => setStep('pix')}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#166534] px-6 py-3 text-sm font-bold text-[#FFFDF9] hover:bg-[#14532D]"
        >
          <span>Ir para o Pix</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
