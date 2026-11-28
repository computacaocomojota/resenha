import { ArrowRight, Check, Crown, Pencil, Plus, Trash2, UserCheck, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useResenha } from '../context/ResenhaContext';

export function ParticipantsStep() {
  const {
    state: { session },
    actions: {
      setTitle,
      addParticipant,
      addParticipantsBulk,
      renameParticipant,
      removeParticipant,
      setMode,
      setStep,
    },
    meta: { participants },
  } = useResenha();

  const [nameInput, setNameInput] = useState('');
  const [bulkMode, setBulkMode] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    if (nameInput.includes(',') || nameInput.includes('\n') || nameInput.includes(';')) {
      addParticipantsBulk(nameInput);
    } else {
      addParticipant(nameInput);
    }
    setNameInput('');
  };

  const startRename = (id: string, currentName: string) => {
    setEditingId(id);
    setEditingName(currentName);
  };

  const saveRename = (id: string) => {
    if (editingName.trim()) {
      renameParticipant(id, editingName.trim());
    }
    setEditingId(null);
    setEditingName('');
  };

  return (
    <section aria-labelledby="step-participants-heading" className="space-y-6">
      <div className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#D94E28]">
          Passo 1 de 4
        </p>
        <h2
          id="step-participants-heading"
          className="font-display text-2xl font-extrabold tracking-tight text-[#1F1C18] sm:text-3xl"
        >
          Quem participou da resenha?
        </h2>
        <p className="text-sm leading-relaxed text-[#6B6258]">
          Digite os nomes da galera. Você pode adicionar um por vez, colar vários separados por
          vírgula ou editar qualquer nome clicando no lápis.
        </p>
      </div>

      {/* Nome do rolê */}
      <div className="rounded-2xl border border-[#1F1C18]/10 bg-[#FFFDF9] p-4">
        <label htmlFor="session-title" className="block text-xs font-semibold text-[#6B6258]">
          Nome do rolê (opcional)
        </label>
        <input
          id="session-title"
          type="text"
          value={session.title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={(e) => {
            if (!e.target.value.trim()) setTitle('Resenha da Galera');
          }}
          placeholder="Ex.: Churrasco em Ilhéus"
          className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3.5 py-2.5 text-sm font-medium text-[#1F1C18] placeholder:text-[#A89F94]"
        />
      </div>

      {/* Formulário para digitar nomes */}
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-2xl border border-[#1F1C18]/10 bg-[#FFFDF9] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="participant-name-input" className="text-sm font-semibold text-[#1F1C18]">
            {bulkMode ? 'Vários nomes de uma vez' : 'Adicionar participante'}
          </label>
          <button
            type="button"
            onClick={() => setBulkMode((v) => !v)}
            className="text-xs font-semibold text-[#D94E28] hover:underline"
          >
            {bulkMode ? 'Modo 1 por 1' : 'Colar lista de nomes'}
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          {bulkMode ? (
            <textarea
              id="participant-name-input"
              rows={3}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="João, Maria, Lucas, Ana..."
              className="w-full flex-1 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#1F1C18] placeholder:text-[#A89F94]"
            />
          ) : (
            <input
              id="participant-name-input"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Nome ou nomes separados por vírgula..."
              className="min-h-[44px] w-full flex-1 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#1F1C18] placeholder:text-[#A89F94]"
            />
          )}

          <button
            type="submit"
            disabled={!nameInput.trim()}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1F1C18] px-5 py-2.5 text-sm font-semibold text-[#FFFDF9] transition-colors hover:bg-[#35302A] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Adicionar</span>
          </button>
        </div>

        {/* Lista editável de participantes */}
        {participants.length > 0 ? (
          <ul className="flex flex-wrap gap-2 pt-2" aria-label="Lista de participantes">
            {participants.map((p) => {
              const isEditing = editingId === p.id;
              return (
                <li
                  key={p.id}
                  className={`inline-flex items-center gap-1.5 rounded-full border py-1.5 pl-2 pr-2 text-sm font-semibold ${p.colorStyle.bg} ${p.colorStyle.text} ${p.colorStyle.border}`}
                >
                  <span
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-[#FFFDF9]"
                    style={{ backgroundColor: p.colorStyle.dot }}
                    aria-hidden="true"
                  >
                    {p.initials}
                  </span>

                  {isEditing ? (
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="text"
                        aria-label={`Novo nome para ${p.name}`}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveRename(p.id);
                          } else if (e.key === 'Escape') {
                            setEditingId(null);
                          }
                        }}
                        autoFocus
                        className="h-7 w-28 rounded-lg border border-[#1F1C18]/25 bg-[#FFFDF9] px-2 text-xs font-semibold text-[#1F1C18]"
                      />
                      <button
                        type="button"
                        onClick={() => saveRename(p.id)}
                        aria-label={`Salvar nome de ${p.name}`}
                        className="rounded-full p-1 text-[#166534] hover:bg-black/10"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancelar edição"
                        className="rounded-full p-1 hover:bg-black/10"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <span>{p.name}</span>
                      <button
                        type="button"
                        onClick={() => startRename(p.id, p.name)}
                        aria-label={`Editar nome de ${p.name}`}
                        className="rounded-full p-1 opacity-75 hover:bg-black/10 hover:opacity-100"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeParticipant(p.id)}
                        aria-label={`Remover ${p.name}`}
                        className="rounded-full p-1 opacity-75 hover:bg-black/10 hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="rounded-xl border border-dashed border-[#1F1C18]/15 bg-[#FAF7F2] px-4 py-4 text-center text-xs text-[#6B6258]">
            Nenhum amigo adicionado ainda. Digite os nomes acima para começar a divisão.
          </div>
        )}
      </form>

      {/* Modo de divisão */}
      <div className="space-y-2.5">
        <span className="block text-sm font-semibold text-[#1F1C18]">
          Como vocês preferem dividir os itens?
        </span>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setMode('self_select')}
            aria-pressed={session.mode === 'self_select'}
            className={`flex min-h-[76px] items-start gap-3 rounded-2xl border p-4 text-left transition-colors ${
              session.mode === 'self_select'
                ? 'border-[#D94E28] bg-[#D94E28]/8'
                : 'border-[#1F1C18]/10 bg-[#FFFDF9] hover:border-[#1F1C18]/25'
            }`}
          >
            <UserCheck
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                session.mode === 'self_select' ? 'text-[#D94E28]' : 'text-[#6B6258]'
              }`}
              aria-hidden="true"
            />
            <div>
              <p className="text-sm font-bold text-[#1F1C18]">Cada pessoa escolhe</p>
              <p className="mt-0.5 text-xs text-[#6B6258]">
                Ideal para passar o celular na roda ou enviar o link para cada um marcar o que
                pegou.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMode('admin_assign')}
            aria-pressed={session.mode === 'admin_assign'}
            className={`flex min-h-[76px] items-start gap-3 rounded-2xl border p-4 text-left transition-colors ${
              session.mode === 'admin_assign'
                ? 'border-[#D94E28] bg-[#D94E28]/8'
                : 'border-[#1F1C18]/10 bg-[#FFFDF9] hover:border-[#1F1C18]/25'
            }`}
          >
            <Crown
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                session.mode === 'admin_assign' ? 'text-[#D94E28]' : 'text-[#6B6258]'
              }`}
              aria-hidden="true"
            />
            <div>
              <p className="text-sm font-bold text-[#1F1C18]">Modo Administrador</p>
              <p className="mt-0.5 text-xs text-[#6B6258]">
                Uma pessoa organiza a lista e marca quem vai pagar cada item da nota.
              </p>
            </div>
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between pt-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6258]">
          <Users className="h-4 w-4" aria-hidden="true" />
          {participants.length} {participants.length === 1 ? 'participante' : 'participantes'}
        </span>

        <button
          type="button"
          onClick={() => setStep('receipts')}
          disabled={participants.length === 0}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#D94E28] px-6 py-3 text-sm font-bold text-[#FFFDF9] transition-colors hover:bg-[#B43B19] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Subir notas fiscais</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
