import path from 'node:path';
import { expect, test } from '@playwright/test';

test.describe('Resenha — Validação passo a passo de edição e fluxo completo', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
  });

  test('layout mobile-first sem overflow horizontal e acessibilidade base', async ({ page }) => {
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page.getByRole('heading', { name: /Quem participou da resenha\?/i })).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    await expect(page.getByRole('button', { name: '1. Galera' })).toHaveAttribute(
      'aria-current',
      'step',
    );
  });

  test('fluxo completo editando todos os campos nos 4 passos + persistência', async ({ page }) => {
    // PASSO 1: Editar título do rolê (limpar + espaços) e renomear participante
    const titleInput = page.getByLabel('Nome do rolê (opcional)');
    await titleInput.fill('');
    await titleInput.pressSequentially('Churrasco na Praia');
    await expect(titleInput).toHaveValue('Churrasco na Praia');

    const nameInput = page.getByLabel('Adicionar participante');
    await nameInput.fill('João, Maria, Lucas');
    await page.getByRole('button', { name: 'Adicionar' }).click();

    await page.getByRole('button', { name: 'Editar nome de Lucas' }).click();
    const renameInput = page.getByLabel('Novo nome para Lucas');
    await renameInput.fill('Lucas Silva');
    await renameInput.press('Enter');
    await expect(page.getByRole('list', { name: 'Lista de participantes' })).toContainText(
      'Lucas Silva',
    );

    // PASSO 2: Nota manual -> editar nome da nota com espaços, itens, unidade, vírgula, taxa e desconto
    await page.getByRole('button', { name: /Subir notas fiscais/i }).click();
    await page.getByRole('button', { name: 'Nota manual' }).click();

    const storeInput = page.getByLabel('Nome do estabelecimento ou nota');
    await storeInput.fill('');
    await storeInput.pressSequentially('Bar do Zé');
    await expect(storeInput).toHaveValue('Bar do Zé');

    await page.getByLabel('Descrição do novo item').fill('Picanha');
    await page.getByLabel('Quantidade do novo item').fill('1');
    await page.getByLabel('Unidade do novo item').selectOption('KG');
    await page.getByLabel('Valor em reais do novo item').fill('100,00');
    await page.getByRole('button', { name: 'Item', exact: true }).click();

    await page.getByLabel('Descrição do novo item').fill('Cerveja');
    await page.getByLabel('Quantidade do novo item').fill('2');
    await page.getByLabel('Valor em reais do novo item').fill('40,00');
    await page.getByRole('button', { name: 'Item', exact: true }).click();

    // Editar item existente (Picanha -> Picanha Premium, qtd 1,5 KG, preço 120,00)
    await page.getByLabel('Descrição do item 1').fill('Picanha Premium');
    await page.getByLabel('Descrição do item 1').blur();
    await page.getByLabel('Quantidade de Picanha Premium').fill('1,5');
    await page.getByLabel('Unidade de Picanha Premium').selectOption('KG');
    await page.getByLabel('Valor total de Picanha Premium').fill('120,00');
    await page.getByLabel('Valor total de Picanha Premium').blur();

    // Taxa (+10,00) e Desconto (-10,00) -> Total: 120 + 40 + 10 - 10 = 160,00
    await page.getByLabel('Taxa / Frete (R$)').fill('10,00');
    await page.getByLabel('Desconto (R$)').fill('10,00');
    await page.getByLabel('Quem pagou no caixa?').selectOption({ label: 'João' });
    await expect(page.getByText('R$ 160,00').first()).toBeVisible();

    // PASSO 3: Rateio + edição inline do item no passo 3 + cotas proporcionais
    await page.getByRole('button', { name: /Dividir 2 itens/i }).click();

    // Editar Cerveja dentro do Passo 3 (de R$ 40,00 para R$ 60,00 -> Total 180,00)
    await page.getByRole('button', { name: 'Editar Cerveja' }).click();
    await page.getByLabel('Editar descrição de Cerveja').fill('Cerveja Artesanal');
    await page.getByLabel('Editar valor de Cerveja').fill('60,00');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Cerveja Artesanal')).toBeVisible();
    await expect(page.getByText('R$ 180,00').first()).toBeVisible();

    // Self-select: Cerveja Artesanal tem 2 UN (R$ 60,00). Testar o LIMITE de 2 UN!
    await page.getByRole('button', { name: /Eu consumi \(João\)/i }).nth(1).click();
    await page.getByRole('button', { name: 'Aumentar cota de João' }).click();
    await expect(page.getByLabel('Quantidade ou peso de João').getByText('2 UN')).toBeVisible();
    await expect(page.getByText(/2\/2 UN · completo/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aumentar cota de João' })).toBeDisabled();

    // Se outra pessoa tentar pegar no modo por quantidade após atingir o limite, fica bloqueado!
    await page.getByRole('button', { name: /Maria/i }).first().click();
    await expect(
      page.getByRole('button', { name: /Limite de 2 UN atingido/i }),
    ).toBeDisabled();

    // Reduzir João para 1 UN -> falta 1 UN, depois usar "Quem consumiu (total)" para dividir o total só entre João e Maria
    await page.getByRole('button', { name: /^João/ }).first().click();
    await page.getByRole('button', { name: 'Diminuir cota de João' }).click();
    await expect(page.getByText(/1\/2 UN · falta 1/i)).toBeVisible();

    await page.getByRole('button', { name: /^Maria/ }).first().click();
    await page.getByRole('button', { name: /Eu consumi \(Maria\)/i }).nth(1).click();

    // Alternar Cerveja Artesanal para "Quem consumiu (total)" e verificar que divide R$ 60 apenas entre João e Maria (R$ 30 cada, Lucas não paga)
    await page
      .getByRole('group', { name: 'Modo de divisão de Cerveja Artesanal' })
      .getByRole('button', { name: 'Quem consumiu (total)' })
      .click();
    await expect(page.getByText(/Total dividido \(2 consumidores\)/i)).toBeVisible();

    // Alternar para Admin e dividir Picanha Premium igualmente entre todos (120 / 3 = 40 cada)
    await page.getByRole('button', { name: /Admin separa/i }).click();
    await page.getByRole('button', { name: 'Dividir entre todos' }).first().click();

    // Verificar no Admin que no modo "Por qtd" também respeita o limite
    await page
      .getByRole('group', { name: 'Modo de divisão de Cerveja Artesanal' })
      .getByRole('button', { name: /Por qtd \(até 2 UN\)/i })
      .click();
    const adminGroupCerveja = page.getByRole('group', { name: 'Atribuir Cerveja Artesanal' });
    await expect(adminGroupCerveja.getByRole('button', { name: /Lucas Silva/i })).toBeDisabled();
    // Voltar para "Quem consumiu (total)" para manter divisão total entre João e Maria
    await page
      .getByRole('group', { name: 'Modo de divisão de Cerveja Artesanal' })
      .getByRole('button', { name: 'Quem consumiu (total)' })
      .click();

    // PASSO 4: Pix -> adicionar 2 chaves, editar uma chave existente, testar regras e QR Code
    await page.getByRole('button', { name: /Ir para o Pix/i }).click();

    await page.getByLabel('Vincular a um participante (opcional)').selectOption({ label: 'João' });
    await page.locator('#pix-key-input').fill('joao@resenha.com.br');
    await page.getByRole('button', { name: /Adicionar chave Pix/i }).click();

    await page.getByLabel('Vincular a um participante (opcional)').selectOption({ label: 'Maria' });
    await page.locator('#pix-key-input').fill('(73) 99988-7766');
    await page.getByRole('button', { name: /Adicionar chave Pix/i }).click();

    // Editar chave Pix da Maria
    await page.getByRole('button', { name: 'Editar chave Pix de Maria' }).click();
    await page.getByLabel('Editar titular de Maria').fill('Maria Oliveira');
    await page.getByLabel('Editar chave Pix de Maria').fill('maria@pix.com');
    await page.getByLabel('Editar cidade de Maria').fill('Salvador');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Maria Oliveira')).toBeVisible();
    await expect(page.getByText(/maria@pix\.com · Salvador/)).toBeVisible();

    // Testar regra Percentual e Valor fixo
    await page
      .getByLabel('Regra de recebimento de Maria Oliveira')
      .selectOption('percentage');
    await page.getByLabel('Percentual de Maria Oliveira').fill('30');
    await page
      .getByLabel('Regra de recebimento de Maria Oliveira')
      .selectOption('fixed_amount');
    await page.getByLabel('Valor fixo de Maria Oliveira').fill('50,00');
    await page
      .getByLabel('Regra de recebimento de Maria Oliveira')
      .selectOption('by_paid_receipts');

    // Garantir que a seção "Transferências Pix geradas" foi removida e expandir extrato
    await expect(page.getByText('Transferências Pix geradas')).toHaveCount(0);

    await page.getByRole('button', { name: /Lucas Silva 1 itens/i }).click();
    await expect(page.getByText('Picanha Premium')).toBeVisible();

    // Abrir Sessão de Resumo Transparente -> tela de seleção "Quem é você?" -> ver código
    await page.getByRole('button', { name: /Abrir resumo transparente/i }).click();
    await expect(page.getByRole('heading', { name: /Quem é você nesta resenha\?/i })).toBeVisible();
    const accessCode = (
      await page.getByTestId('summary-access-code').textContent()
    )?.trim() ?? '';
    expect(accessCode.startsWith('RSN3-')).toBe(true);

    // Simular outro amigo (Lucas Silva) abrindo o app zerado e acessando a sessão pelo código
    await page.getByRole('button', { name: 'Iniciar nova resenha' }).click();
    await expect(page.getByRole('heading', { name: /Quem participou da resenha\?/i })).toBeVisible();

    await page.getByRole('button', { name: 'Código', exact: true }).click();
    await page.getByLabel('Acessar sessão de resumo com código').fill(accessCode);
    await page.getByRole('button', { name: 'Abrir resumo' }).click();

    // Lucas Silva seleciona seu próprio nome na lista
    await expect(page.getByRole('heading', { name: /Quem é você nesta resenha\?/i })).toBeVisible();
    await page.getByRole('button', { name: /Lucas Silva/i }).click();

    // Deve ver o resumo do que ele consumiu (Picanha Premium = R$ 40,00) e apenas a chave Pix do João (quem comprou a nota) + QR Code
    await expect(page.getByRole('heading', { name: 'Resumo de Lucas Silva' })).toBeVisible();
    await expect(page.getByText('Picanha Premium').first()).toBeVisible();
    await expect(page.getByText(/joao@resenha\.com\.br/)).toBeVisible();
    await expect(page.getByText(/maria@pix\.com/)).toHaveCount(0);
    await page.getByRole('button', { name: 'QR Code' }).first().click();
    await expect(page.getByAltText('QR Code Pix')).toBeVisible();

    // Deve conseguir ver o resumo dos outros participantes e a auditoria completa também
    await page.getByRole('tab', { name: 'Ver resumo dos outros' }).click();
    await expect(page.getByText('Auditoria transparente por nota fiscal')).toBeVisible();
    await expect(page.getByText('2 UN · Cerveja Artesanal')).toBeVisible();

    // Persistência ao recarregar
    await page.reload();
    await expect(page.getByText('Churrasco na Praia')).toBeVisible();
  });

  test('lê nota fiscal real (IMG_9949.jpg) via OCR e permite editar itens extraídos', async ({
    page,
  }) => {
    await page.getByLabel('Adicionar participante').fill('João, Maria');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    await page.getByRole('button', { name: /Subir notas fiscais/i }).click();

    const receiptPath = path.resolve(process.cwd(), 'IMG_9949.jpg');
    await page.locator('#receipt-file-input').setInputFiles(receiptPath);

    await expect(page.getByText(/itens extraídos/i)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByLabel('Nome do estabelecimento ou nota')).toHaveValue(/Atakarejo/i);

    // Verificar exibição de preço unitário estruturado e ausência de overflow horizontal
    await expect(page.getByText(/Preço unitário:/i).first()).toBeVisible();
    await expect(page.getByText(/R\$\s*\d+,\d{2}\/[A-Z]{1,4}/).first()).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Editar item extraído pelo OCR (corrigindo descrição, quantidade, unidade e valor)
    const firstDesc = page.getByLabel('Descrição do item 1');
    await firstDesc.fill('Stella Artois 350ml CX');
    await firstDesc.blur();

    const firstQty = page.getByLabel('Quantidade de Stella Artois 350ml CX');
    await firstQty.fill('2');
    await firstQty.blur();

    await page.getByLabel('Unidade de Stella Artois 350ml CX').selectOption('CX');

    const firstPrice = page.getByLabel('Valor total de Stella Artois 350ml CX');
    await firstPrice.fill('71,84');
    await firstPrice.blur();

    await expect(page.getByText(/R\$\s*35,92\/CX/).first()).toBeVisible();
    const hasOverflowAfterEdit = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasOverflowAfterEdit).toBe(false);

    await page.getByRole('button', { name: /Dividir \d+ itens/i }).click();
    await expect(page.getByText('Stella Artois 350ml CX')).toBeVisible();
  });

  test('extrai as 3 imagens modelo (notas-extraidas) com 32 itens e R$ 664,11 e valida todo o fluxo', async ({
    page,
  }) => {
    await page.getByLabel('Adicionar participante').fill('João, Maria, Lucas');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    await page.getByRole('button', { name: /Subir notas fiscais/i }).click();

    const files = [
      path.resolve(process.cwd(), 'notas-extraidas/nota-1-IMG_9947.png'),
      path.resolve(process.cwd(), 'notas-extraidas/nota-2-IMG_9948.png'),
      path.resolve(process.cwd(), 'notas-extraidas/nota-3-IMG_9949.png'),
    ];
    await page.locator('#receipt-file-input').setInputFiles(files);

    await expect(page.getByText('21 itens extraídos de Atakarejo')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('7 itens extraídos de Atakarejo')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('4 itens extraídos de Atakarejo')).toBeVisible({ timeout: 60_000 });

    // Total consolidado exato: 490,92 + 73,79 + 99,40 = R$ 664,11 e 32 itens!
    await expect(page.getByText(/R\$\s*664,11/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dividir 32 itens' })).toBeEnabled();

    // Definir quem pagou cada nota (Nota 1 = João, Nota 2 = Maria, Nota 3 = Maria)
    const payers = page.getByLabel('Quem pagou no caixa?');
    await payers.nth(0).selectOption({ label: 'João' });
    await payers.nth(1).selectOption({ label: 'Maria' });
    await payers.nth(2).selectOption({ label: 'Maria' });

    // Ir para o Rateio e dividir todos os itens igualmente
    await page.getByRole('button', { name: 'Dividir 32 itens' }).click();
    await page.getByRole('button', { name: /Dividir restantes igual/i }).click();

    // Ir para o Pix, cadastrar chaves de João e Maria e validar resumo individual por código
    await page.getByRole('button', { name: /Ir para o Pix/i }).click();
    await page.getByLabel('Vincular a um participante (opcional)').selectOption({ label: 'João' });
    await page.locator('#pix-key-input').fill('joao@resenha.com.br');
    await page.getByRole('button', { name: /Adicionar chave Pix/i }).click();

    await page.getByLabel('Vincular a um participante (opcional)').selectOption({ label: 'Maria' });
    await page.locator('#pix-key-input').fill('(73) 99988-7766');
    await page.getByRole('button', { name: /Adicionar chave Pix/i }).click();

    await page.getByRole('button', { name: /Abrir resumo transparente/i }).click();
    await page.getByRole('button', { name: /Lucas/i }).click();

    // Lucas consumiu das notas de João e Maria -> deve ver as duas chaves Pix para pagar!
    await expect(page.getByRole('heading', { name: 'Resumo de Lucas' })).toBeVisible();
    await expect(page.getByText(/joao@resenha\.com\.br/)).toBeVisible();
    await expect(page.getByText(/\(73\) 99988-7766/)).toBeVisible();
  });

  test('encurta o link para #k= quando /api/s está ativo e abre resumo direto pelo link curto', async ({
    page,
  }) => {
    const kvStore = new Map<string, string>();
    await page.route('**/api/s**', async (route) => {
      const req = route.request();
      if (req.method() === 'POST') {
        const body = req.postDataJSON() as { payload: string; view: string };
        kvStore.set('z9x8c7', JSON.stringify(body));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, id: 'z9x8c7' }),
        });
        return;
      }
      const id = new URL(req.url()).searchParams.get('id') ?? '';
      const raw = kvStore.get(id);
      if (!raw) {
        await route.fulfill({ status: 404, body: JSON.stringify({ ok: false }) });
        return;
      }
      const parsed = JSON.parse(raw) as { payload: string; view: string };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, ...parsed }),
      });
    });

    await page.getByLabel('Adicionar participante').fill('João, Lucas');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    await page.getByRole('button', { name: /Subir notas fiscais/i }).click();
    await page.getByRole('button', { name: 'Nota manual' }).click();
    await page.getByLabel('Descrição do novo item').fill('Picanha');
    await page.getByLabel('Valor em reais do novo item').fill('100,00');
    await page.getByRole('button', { name: 'Item', exact: true }).click();
    await page.getByLabel('Quem pagou no caixa?').selectOption({ label: 'João' });

    await page.getByRole('button', { name: /Dividir 1 itens/i }).click();
    await page.getByRole('button', { name: /Dividir restantes igual/i }).click();

    await page.getByRole('button', { name: /Ir para o Pix/i }).click();
    await page.getByLabel('Vincular a um participante (opcional)').selectOption({ label: 'João' });
    await page.locator('#pix-key-input').fill('joao@resenha.com.br');
    await page.getByRole('button', { name: /Adicionar chave Pix/i }).click();

    // Verifica que o link curto #k=z9x8c7 foi gerado na parte de Pix!
    await expect(page.getByText(/#k=z9x8c7/)).toBeVisible();
    await expect(page.getByText('RES-z9x8c7')).toBeVisible();

    // Abre diretamente pelo link curto #k=z9x8c7 em uma sessão limpa
    await page.evaluate(() => localStorage.clear());
    await page.goto('/#k=z9x8c7');
    await expect(page.getByRole('heading', { name: /Quem é você nesta resenha\?/i })).toBeVisible();
    await page.getByRole('button', { name: /Lucas/i }).click();
    await expect(page.getByRole('heading', { name: 'Resumo de Lucas' })).toBeVisible();
    await expect(page.getByText(/joao@resenha\.com\.br/)).toBeVisible();
  });

  test('admin marca item como comum de todos e cada amigo escolhe apenas os itens individuais', async ({
    page,
  }) => {
    await page.getByLabel('Adicionar participante').fill('João, Maria');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    await page.getByRole('button', { name: /Subir notas fiscais/i }).click();
    await page.getByRole('button', { name: 'Nota manual' }).click();

    await page.getByLabel('Descrição do novo item').fill('Carvão');
    await page.getByLabel('Valor em reais do novo item').fill('20,00');
    await page.getByRole('button', { name: 'Item', exact: true }).click();

    await page.getByLabel('Descrição do novo item').fill('Cerveja');
    await page.getByLabel('Valor em reais do novo item').fill('30,00');
    await page.getByRole('button', { name: 'Item', exact: true }).click();

    await page.getByLabel('Quem pagou no caixa?').selectOption({ label: 'João' });
    await page.getByRole('button', { name: /Dividir 2 itens/i }).click();

    // Admin marca apenas Carvão como comum de todos
    await page.getByRole('button', { name: 'Admin separa' }).click();
    const commonButtons = page.getByRole('button', { name: 'Comum de todos' });
    await commonButtons.first().click();

    await expect(page.getByRole('button', { name: /Comuns \(1\)/i })).toBeVisible();

    // Troca para o modo onde cada um escolhe o restante
    await page.getByRole('button', { name: 'Cada um escolhe' }).click();

    await expect(page.getByText(/Escolha o que você consumiu \(1\)/i)).toBeVisible();
    await expect(page.getByText(/Itens comuns de todos \(já divididos · 1\)/i)).toBeVisible();
    await expect(page.getByText(/Item comum de todos — já incluído para João \(R\$\s*10,00\)/i)).toBeVisible();

    // João seleciona Cerveja como consumo individual
    await page.getByRole('button', { name: /Eu consumi \(João\)/i }).click();

    await page.getByRole('button', { name: /Ir para o Pix/i }).click();
    await expect(
      page.getByRole('button', { name: /João 2 itens .*R\$\s*40,00/i }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Maria 1 itens .*R\$\s*10,00/i })).toBeVisible();
  });
});
