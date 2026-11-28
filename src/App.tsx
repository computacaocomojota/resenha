import { KeyRound, RotateCcw, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ParticipantsStep } from './presentation/components/ParticipantsStep';
import { PixCheckoutStep } from './presentation/components/PixCheckoutStep';
import { ReceiptsStep } from './presentation/components/ReceiptsStep';
import { SplitStep } from './presentation/components/SplitStep';
import { SummaryTransparencyStep } from './presentation/components/SummaryTransparencyStep';
import { ResenhaProvider, useResenha, type WizardStep } from './presentation/context/ResenhaContext';

const STEPS: Array<{ id: WizardStep; label: string }> = [
  { id: 'participants', label: '1. Galera' },
  { id: 'receipts', label: '2. Notas' },
  { id: 'split', label: '3. Rateio' },
  { id: 'pix', label: '4. Pix' },
];

function ResenhaShell() {
  const {
    state: { session, step, settlement, announcement },
    actions: { setStep, openByAccessCode, resetSession },
  } = useResenha();

  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState('');

  const handleOpenCode = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await openByAccessCode(codeInput);
    if (ok) {
      setCodeError('');
      setCodeInput('');
      setCodeDrawerOpen(false);
    } else {
      setCodeError('Código inválido ou não encontrado. Cole o código (RES-... / RSN3-...) ou o link.');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#1F1C18]">
      {/* Live region para leitores de tela */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <header className="sticky top-0 z-30 border-b border-[#1F1C18]/10 bg-[#FAF7F2]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-extrabold tracking-tight text-[#1F1C18] sm:text-xl">
              Resenha<span className="text-[#D94E28]">.</span>
            </h1>
            <p className="truncate text-[11px] font-medium text-[#6B6258]">{session.title}</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B6258]">
                Total geral
              </p>
              <p className="font-display text-base font-extrabold text-[#1F1C18] tabular-money">
                {settlement.grandTotalAllReceipts.formatBrl()}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setCodeError('');
                setCodeDrawerOpen((v) => !v);
              }}
              aria-expanded={codeDrawerOpen}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#1F1C18]/12 bg-[#FFFDF9] px-3 text-xs font-bold text-[#1F1C18] hover:bg-[#EFE9DF]"
              title="Acessar resumo usando código"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#D94E28]" aria-hidden="true" />
              <span>Código</span>
            </button>

            <button
              type="button"
              onClick={resetSession}
              title="Iniciar nova resenha"
              aria-label="Iniciar nova resenha"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#1F1C18]/12 bg-[#FFFDF9] text-[#6B6258] hover:bg-[#EFE9DF] hover:text-[#1F1C18]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Painel inline para acessar resumo por código */}
        {codeDrawerOpen && (
          <form
            onSubmit={(e) => void handleOpenCode(e)}
            className="mx-auto max-w-2xl border-t border-[#1F1C18]/10 bg-[#FFFDF9] px-4 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="access-code-input" className="text-xs font-bold text-[#1F1C18]">
                Acessar sessão de resumo com código
              </label>
              <button
                type="button"
                onClick={() => setCodeDrawerOpen(false)}
                aria-label="Fechar campo de código"
                className="rounded-lg p-1 text-[#6B6258] hover:bg-[#EFE9DF]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-2 flex gap-2">
              <input
                id="access-code-input"
                type="text"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  setCodeError('');
                }}
                placeholder="Cole o código RSN3-... ou RES-..."
                className="min-h-[42px] flex-1 rounded-xl border border-[#EFE9DF] bg-[#FAF7F2] px-3 font-mono text-xs text-[#1F1C18]"
              />
              <button
                type="submit"
                className="min-h-[42px] rounded-xl bg-[#D94E28] px-4 text-xs font-bold text-[#FFFDF9] hover:bg-[#B43B19]"
              >
                Abrir resumo
              </button>
            </div>
            {codeError && (
              <p role="alert" className="mt-1.5 text-xs font-semibold text-[#A33112]">
                {codeError}
              </p>
            )}
          </form>
        )}

        {/* Navegação de passos Mobile-First */}
        <nav
          aria-label="Etapas da divisão"
          className="mx-auto grid max-w-2xl grid-cols-5 gap-1 px-4 pb-2.5"
        >
          {STEPS.map((s) => {
            const active = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                aria-current={active ? 'step' : undefined}
                className={`min-h-[38px] rounded-xl px-1.5 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#1F1C18] text-[#FFFDF9]'
                    : 'bg-[#EFE9DF]/65 text-[#6B6258] hover:bg-[#EFE9DF] hover:text-[#1F1C18]'
                }`}
              >
                {s.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setStep('summary')}
            aria-current={step === 'summary' ? 'step' : undefined}
            className={`min-h-[38px] rounded-xl px-1.5 text-xs font-bold transition-colors ${
              step === 'summary'
                ? 'bg-[#166534] text-[#FFFDF9]'
                : 'bg-[#166534]/12 text-[#166534] hover:bg-[#166534]/20'
            }`}
          >
            Resumo
          </button>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-2xl px-4 py-6">
        {step === 'participants' && <ParticipantsStep />}
        {step === 'receipts' && <ReceiptsStep />}
        {step === 'split' && <SplitStep />}
        {step === 'pix' && <PixCheckoutStep />}
        {step === 'summary' && <SummaryTransparencyStep />}
      </main>
    </div>
  );
}

export function App() {
  return (
    <ResenhaProvider>
      <ResenhaShell />
    </ResenhaProvider>
  );
}

export default App;
