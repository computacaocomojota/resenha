import { RotateCcw } from 'lucide-react';
import { ParticipantsStep } from './presentation/components/ParticipantsStep';
import { PixCheckoutStep } from './presentation/components/PixCheckoutStep';
import { ReceiptsStep } from './presentation/components/ReceiptsStep';
import { SplitStep } from './presentation/components/SplitStep';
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
    actions: { setStep, resetSession },
  } = useResenha();

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#1F1C18]">
      {/* Live region para leitores de tela */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <header className="sticky top-0 z-30 border-b border-[#1F1C18]/10 bg-[#FAF7F2]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-extrabold tracking-tight text-[#1F1C18] sm:text-xl">
              Resenha<span className="text-[#D94E28]">.</span>
            </h1>
            <p className="truncate text-[11px] font-medium text-[#6B6258]">{session.title}</p>
          </div>

          <div className="flex items-center gap-3">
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
              onClick={resetSession}
              title="Iniciar nova resenha"
              aria-label="Iniciar nova resenha"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#1F1C18]/12 bg-[#FFFDF9] text-[#6B6258] hover:bg-[#EFE9DF] hover:text-[#1F1C18]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Navegação de passos Mobile-First */}
        <nav
          aria-label="Etapas da divisão"
          className="mx-auto grid max-w-2xl grid-cols-4 gap-1 px-4 pb-2.5"
        >
          {STEPS.map((s) => {
            const active = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                aria-current={active ? 'step' : undefined}
                className={`min-h-[38px] rounded-xl px-2 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#1F1C18] text-[#FFFDF9]'
                    : 'bg-[#EFE9DF]/65 text-[#6B6258] hover:bg-[#EFE9DF] hover:text-[#1F1C18]'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-2xl px-4 py-6">
        {step === 'participants' && <ParticipantsStep />}
        {step === 'receipts' && <ReceiptsStep />}
        {step === 'split' && <SplitStep />}
        {step === 'pix' && <PixCheckoutStep />}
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
