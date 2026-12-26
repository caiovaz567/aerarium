# Aerarium com MCP

O MCP deixa uma IA consultar o Aerarium e lançar nele, por conversa. Esta primeira parte é para o dia a dia. O resto é a referência técnica.

## O que dá para pedir

| Você fala                                          | A IA faz                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------- |
| "Quanto sobra em janeiro?"                         | Mostra entradas, saídas, disponível e quanto o Pai deve               |
| "O que eu lancei no PicPay esse mês?"              | Lista compras e parcelas, com "3 de 10" e quanto falta                |
| "Compara a fatura do PicPay com o que eu lancei"   | Traz a fatura do banco, compra por compra, sem gravar nada            |
| "Gastei 45 no mercado, no Nubank"                  | Confirma com você e lança a compra                                    |
| "Comprei uma geladeira em 10x de 129 no Santander" | Cadastra uma vez, e cada mês mostra a sua parcela                     |
| "Aquele sofá era em 6x"                            | Troca a compra inteira por um parcelado, depois do seu "pode remover" |
| "O Pai me devolveu 300"                            | Registra o repasse, sem contar como renda                             |
| "Paguei a fatura do Nubank"                        | Marca a fatura como paga, sem criar outro gasto                       |
| "Lança o seguro em março"                          | Cria os meses que faltam, como o app, e lança                         |
| "Lancei errado, pode remover"                      | Esconde o lançamento. Dá para recuperar                               |

O que ela não faz: criar cartão, categoria ou assinatura, mudar parcelado que já tem parcela paga e mexer em compra de fatura paga. Isso é pelo app.

Antes de conectar, pense em para onde vão os dados: a empresa da IA recebe tudo o que ela consultar, inclusive as compras do Pai. Comece com um token só de leitura e libere o resto quando confiar.

## Como funciona

O servidor usa [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) sem sessão. Escolha um cliente que aceite URL remota e um cabeçalho Bearer personalizado. Clientes que exigem OAuth precisam de outro fluxo de autenticação. Nenhuma ferramenta executa SQL enviado pelo cliente.

Só o dono do app usa. A conta vem do secret `MCP_OWNER_USER_ID` ou, sem ele, de `PLUGGY_OWNER_USER_ID`, que a produção já tem. Para as outras contas a opção não aparece em Ajustes, e o servidor recusa criar tokens (403) ou usar um token (401). Sem nenhum dos dois secrets, ninguém entra. No Supabase local, com dados fictícios, qualquer conta usa.

## Criar e revogar um token

1. Entre no Aerarium do ambiente desejado. Abra **Ajustes → Conta → Acesso por IA**.
2. Dê um nome, escolha a validade e marque só as permissões necessárias. O padrão é leitura por 30 dias. Crie um token por cliente.
3. Toque em **Criar token** e copie o valor para o gerenciador de segredos do cliente. O valor aparece uma vez. Evite colar em conversa, URL, arquivo versionado ou histórico do terminal.
4. Para cortar o acesso, volte à mesma tela, confira o nome, a criação, o último uso e a validade. Toque em **Revogar** e **Confirmar**. Para trocar de token, crie outro e revogue o antigo. A revogação vale para novas chamadas e preserva os demais tokens.

Quem tiver o token tem as permissões concedidas. Deixe a confirmação de ferramentas ligada no cliente. Os campos de confirmação representam o que o cliente declara. O servidor não tem acesso à conversa para provar que foi você quem confirmou.

| Escopo   | Ferramentas                                                                                                                      | Uso                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `read`   | `cadastros`, `resumo_mensal`, `listar_lancamentos`, `faturas`, `listar_assinaturas`                                              | Consultar apenas a própria conta              |
| `write`  | `criar_lancamento`, `criar_parcelado`, `criar_assinatura`, `criar_mes`, `editar_lancamento`, `editar_cartao`, `marcar_como_pago` | Registrar após conferir os dados              |
| `delete` | `remover_lancamento`, `remover_assinatura`                                                                                       | Ocultar um lançamento, só após “pode remover” |

`converter_em_parcelado` precisa de `write` e `delete` juntos, porque lança e remove.

Os escopos são independentes. Para a IA consultar os IDs antes de escrever, marque também `read`.

## Banco (Pluggy)

| Ferramenta            | Escopo  | O que faz                                                                                                                                                                           |
| --------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status_pluggy`       | `read`  | Contas conectadas: cartão ligado, situação, última sincronização e erro                                                                                                             |
| `fatura_banco`        | `read`  | Fatura de um cartão num mês como está no banco, compra por compra, comparada com o que foi lançado. Não grava nada. Com `sincronizar_antes`, sincroniza antes, só se houver `write` |
| `sincronizar_pluggy`  | `write` | Pede dados novos ao banco e importa com as regras do app. Sem `cartao_id` nem `conta_id`, todas as contas                                                                           |
| `ajustar_total_banco` | `write` | Corrige à mão o total do banco de uma fatura, ou desfaz o ajuste com `total: null`                                                                                                  |

```jsonl
{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"status_pluggy","arguments":{}}}
{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"fatura_banco","arguments":{"cartao_id":"11111111-1111-4111-8111-111111111111","mes":"2026-12"}}}
{"jsonrpc":"2.0","id":14,"method":"tools/call","params":{"name":"sincronizar_pluggy","arguments":{"cartao_id":"11111111-1111-4111-8111-111111111111","confirmado":true}}}
{"jsonrpc":"2.0","id":20,"method":"tools/call","params":{"name":"ajustar_total_banco","arguments":{"cartao_id":"11111111-1111-4111-8111-111111111111","mes":"2026-12","total":50000,"motivo":"total do app do banco, Pluggy atrasada","confirmado":true,"chave_idempotencia":"exemplo-20"}}}
```

- **Comparação:** cada compra vem como `lancado`, `lancado_em_outro_mes` ou `so_no_banco`, e `so_no_aerarium` lista o que foi lançado e o banco não tem. O par sai do ID do banco, da parcela, do valor com até 3 dias de diferença, da assinatura ou do valor na mesma fatura (`compareBill` em `src/domain/bankBill.ts`). O banco não sabe quem comprou: `de_quem` só aparece no que foi lançado.
- **Parcelas esperadas:** alguns bancos (PicPay) só mandam as parcelas da fatura depois do vencimento. `parcelas_esperadas` calcula a próxima de cada uma pela fatura anterior, fora da soma, e `falta_explicar_com_parcelas_esperadas` mostra o que ainda sobra.
- **Cartão não ligado ao banco:** mande também a `conta_id` de `status_pluggy`. É só consulta: não liga o cartão nem importa nada.
- **Conferência:** `falta_explicar` é o total da fatura fechada menos compras, mais estornos. Se não for zero, pode ser juros, IOF, anuidade ou compra que a Pluggy não mandou: confira o PDF. Pagamento da fatura aparece como `nao_conta_como_gasto`.
- **Mês:** a Pluggy só diz a fatura de cada compra depois do vencimento. Até lá vale a data de fechamento, com um aviso. Parcela a partir da segunda pode vir datada no vencimento ou no dia da compra: entra na fatura fechada enquanto couber no total do banco, uma por compra, marcada como `mes_provavel`, e sai da seguinte.
- **Importação:** o mesmo código do app (`src/data/bank.ts` e `src/domain/bank.ts`), empacotado em `supabase/functions/_shared/bankRules.gen.js` por `npm run mcp:rules`. Um teste falha se o arquivo ficar velho. Com **Trazer as compras do banco** desligado, só o total da fatura fechada é gravado. Total digitado depois de a fatura fechar fica, e o conflito aparece no resumo. A primeira busca é sempre pelo app, com prévia.
- **Total ajustado à mão:** `ajustar_total_banco` guarda o valor à parte (`invoices.bank_total_manual`), sem mexer no que a Pluggy mandou nem em lançamento. Ele passa a valer em `faturas`, `fatura_banco` e no app, e só muda a divisão, nunca a parte do dono. As leituras dizem `origem_total` (`pluggy` ou `manual`, que inclui o total digitado no app em cartão sem o do banco) e `fatura_banco` traz `total_pluggy` e um aviso com o motivo. Se a Pluggy mandar o mesmo valor, o ajuste sai sozinho. Se mandar outro, o ajuste fica e o conflito aparece no resumo. Recusa valor negativo ou acima do limite do cartão, quando o banco informa o limite. O histórico guarda antes e depois, com o motivo só em hash.
- **Sem duplicar:** os IDs da Pluggy ficam em `bank_records`, e um bloqueio por conta deixa uma importação por vez. Cada conexão tem seu próprio ponto de retorno: se uma falhar, só ela é desfeita.
- **Espera:** a leitura do banco acontece fora da transação, por até 40 segundos. Se já houver atualização em andamento, a resposta avisa e nada novo é pedido. A Pluggy aceita cerca de um pedido por hora. O MCP aceita 6 chamadas ao banco por minuto por token.
- **Privacidade:** saem só os campos escolhidos em `supabase/functions/mcp/bank.ts`. CPF, nome do titular, número do cartão, IDs da Pluggy e chaves nunca saem, e números com cara de CPF, CNPJ ou cartão no nome da compra viram `[número oculto]`. Conta que precisa reconectar é resolvida em meu.pluggy.ai, nunca com senha pelo MCP.
- **Secrets:** os mesmos da função `bank` (`PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS`). Quem usa o MCP vê essas conexões: `MCP_OWNER_USER_ID` tem que ser a conta dona delas. No desenvolvimento `PLUGGY_ITEM_IDS` é o Sandbox, com compras inventadas. Mas as chaves são da mesma aplicação da Pluggy: contas copiadas da produção (`npm run dev:copiar-prod`) leem o banco **real**.

## Conectar

Copie o **Endereço MCP** da tela. Cada ambiente tem seus próprios tokens.

| Ambiente                    | URL depois da instalação                                    |
| --------------------------- | ----------------------------------------------------------- |
| Local com dados fictícios   | `http://127.0.0.1:54321/functions/v1/mcp`                   |
| Desenvolvimento             | `https://idvbrfbudoxvubxpqdzs.supabase.co/functions/v1/mcp` |
| Produção, só após aprovação | `https://kpzupvajcjhjoarxjcvq.supabase.co/functions/v1/mcp` |

Configure o transporte Streamable HTTP e o cabeçalho `Authorization: Bearer <token>`. Se o cliente tiver um campo próprio para o token Bearer, informe apenas o valor. Use HTTPS fora do Docker local. O cliente manda um POST por mensagem com os cabeçalhos abaixo.

```http
Authorization: Bearer <token>
Content-Type: application/json
Accept: application/json, text/event-stream
```

Exemplos com dados fictícios. Envie cada linha separadamente. Após a inicialização, inclua `MCP-Protocol-Version` com a versão negociada. As respostas são JSON. Notificações aceitas retornam 202 sem corpo. GET retorna 405.

```jsonl
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"exemplo","version":"1.0"},"capabilities":{}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"ping"}
{"jsonrpc":"2.0","id":3,"method":"tools/list"}
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"cadastros","arguments":{}}}
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"resumo_mensal","arguments":{"mes":"2026-10"}}}
{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"listar_lancamentos","arguments":{"mes":"2026-10","de_quem":"pai","pagina":1,"limite":20}}}
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"faturas","arguments":{"mes":"2026-10"}}}
```

Use os IDs e meses de `cadastros`. A lista aceita também `cartao_id` e `categoria_id`, até 100 itens por página. Siga `proxima_pagina` até receber `null`. Os dados ficam em `result.content[0].text`. Verifique `result.isError` antes de interpretar o texto como JSON.

## Escrever com confirmação

**Dinheiro é sempre em centavos inteiros.** R$ 12,34 vira `1234`. Confirme valor, descrição, cartão e mês com o usuário antes de qualquer alteração. Use uma `chave_idempotencia` nova por operação. Se a conexão cair, repita os mesmos argumentos com a mesma chave e o mesmo token. Uma chave já usada com outros dados dá erro. O ID JSON-RPC identifica a mensagem e não evita duplicações.

Exemplos independentes de argumentos para `tools/call`. Substitua os IDs fictícios. Envie a confirmação somente depois de recebê-la.

```jsonl
{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"criar_lancamento","arguments":{"tipo":"compra","descricao":"Padaria","valor":1234,"mes":"2026-10","cartao_id":"11111111-1111-4111-8111-111111111111","de_quem":"pai","confirmado":true,"chave_idempotencia":"exemplo-8"}}}
{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"editar_lancamento","arguments":{"tipo":"compra","id":"22222222-2222-4222-8222-222222222222","mes":"2026-10","valor":1250,"confirmado":true,"chave_idempotencia":"exemplo-9"}}}
{"jsonrpc":"2.0","id":19,"method":"tools/call","params":{"name":"editar_lancamento","arguments":{"tipo":"compra","id":"22222222-2222-4222-8222-222222222222","mes":"2026-12","data":"2026-12-03","confirmado":true,"chave_idempotencia":"exemplo-19"}}}
{"jsonrpc":"2.0","id":21,"method":"tools/call","params":{"name":"editar_cartao","arguments":{"cartao_id":"11111111-1111-4111-8111-111111111111","dia_fechamento":26,"dia_vencimento":4,"confirmado":true,"chave_idempotencia":"exemplo-21"}}}
{"jsonrpc":"2.0","id":22,"method":"tools/call","params":{"name":"listar_assinaturas","arguments":{}}}
{"jsonrpc":"2.0","id":23,"method":"tools/call","params":{"name":"criar_assinatura","arguments":{"descricao":"Mensalidade do cartão","valor":5000,"cartao_id":"11111111-1111-4111-8111-111111111111","de_quem":"eu","mes_inicio":"2027-01","dia_cobranca":25,"confirmado":true,"chave_idempotencia":"exemplo-23"}}}
{"jsonrpc":"2.0","id":24,"method":"tools/call","params":{"name":"remover_assinatura","arguments":{"id":"55555555-5555-4555-8555-555555555555","confirmacao":"pode remover","chave_idempotencia":"exemplo-24"}}}
{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"marcar_como_pago","arguments":{"tipo":"fatura","id":"33333333-3333-4333-8333-333333333333","mes":"2026-10","confirmado":true,"chave_idempotencia":"exemplo-10"}}}
{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"remover_lancamento","arguments":{"tipo":"conta","id":"44444444-4444-4444-8444-444444444444","mes":"2026-10","confirmacao":"pode remover","chave_idempotencia":"exemplo-11"}}}
{"jsonrpc":"2.0","id":15,"method":"tools/call","params":{"name":"criar_mes","arguments":{"mes":"2027-02","confirmado":true}}}
{"jsonrpc":"2.0","id":16,"method":"tools/call","params":{"name":"criar_lancamento","arguments":{"tipo":"conta","descricao":"Seguro","valor":9000,"mes":"2027-02","de_quem":"eu","criar_mes_se_nao_existir":true,"confirmado":true,"chave_idempotencia":"exemplo-16"}}}
{"jsonrpc":"2.0","id":17,"method":"tools/call","params":{"name":"criar_parcelado","arguments":{"descricao":"Geladeira","cartao_id":"11111111-1111-4111-8111-111111111111","de_quem":"eu","mes_primeira_parcela":"2027-01","numero_parcelas":10,"valor_parcela":12900,"confirmado":true,"chave_idempotencia":"exemplo-17"}}}
{"jsonrpc":"2.0","id":18,"method":"tools/call","params":{"name":"converter_em_parcelado","arguments":{"id":"22222222-2222-4222-8222-222222222222","mes":"2026-10","descricao":"Sofá","cartao_id":"11111111-1111-4111-8111-111111111111","de_quem":"eu","mes_primeira_parcela":"2026-10","numero_parcelas":6,"valor_total":60000,"confirmacao":"pode remover","chave_idempotencia":"exemplo-18"}}}
```

- `criar_parcelado` cadastra a compra uma vez, com o código do Lançar (`buildLaunch`), e cada mês mostra a sua parcela, inclusive os que ainda não existem. Recebe `cartao_id`, `de_quem`, `mes_primeira_parcela` (a fatura, de 12 meses atrás a 24 à frente), `numero_parcelas` de 2 a 48 e `valor_parcela` ou `valor_total`. Com os dois, precisam bater, com folga menor que um centavo por parcela. A última leva o resto da divisão. Nos meses que já existem, abre a fatura do cartão que faltar. Recusa se alguma fatura do período já estiver paga: o total dela é congelado.
- `converter_em_parcelado` recebe os mesmos dados, mais `id`, `mes` e `tipo` (`compra` ou `conta`) do lançamento antigo e `confirmacao: "pode remover"`. Cria o parcelado e marca o antigo como removido na mesma transação. Sem `categoria_id`, herda a do antigo. A resposta traz `removido` com o valor, para conferir com o do parcelado.
- `editar_lancamento` e `remover_lancamento` aceitam `tipo: "parcelado"`, com o `id` do parcelado e um `mes` em que ele tem parcela. A edição muda descrição, categoria e `de_quem` em todos os meses. Para outro valor, número de parcelas, cartão ou mês, remova e crie de novo. A remoção tira a compra toda. Com alguma parcela paga, o MCP não remove nem troca de pessoa, porque mudaria meses fechados. Parcelado ligado ao banco também só sai pelo app.
- `criar_mes` recebe `mes` e `confirmado`. Usa o código do app (`src/features/meses/forecast.ts`): copia contas e entradas do mês anterior, leva a sobra e abre uma fatura estimada por cartão. Além do último mês, cria também os que faltam no caminho e lista em `meses_criados`. Um mês antigo sem o anterior nasce sem contas nem entradas, como o primeiro de uma conta. Se já existir, responde `ja_existia` e não muda nada. A janela vai de 12 meses atrás a 24 à frente.
- `criar_mes_se_nao_existir: true` em `criar_lancamento` cria o mês pela mesma regra e lança na mesma transação: se o lançamento falhar, nenhum mês fica. Sem ele, um mês ausente continua dando erro.
- A sobra levada é a de hoje. Se o mês anterior mudar depois, o app oferece o valor novo nas Entradas. Serve para conta, entrada ou compra única. Parcela não precisa de mês criado: use `criar_parcelado`.
- `compra` usa cartão e `de_quem` igual a `eu` ou `pai`. O perfil do Pai precisa estar ativo. O servidor cria a fatura ausente em um mês já cadastrado. Cartões que importam compras não recebem novas compras manuais. Em compras importadas, editar a descrição altera a observação e preserva o nome do banco.
- `data` (AAAA-MM-DD, opcional) é o dia da compra ou da conta, em `criar_lancamento` e `editar_lancamento`. Sem ela, vale hoje, com a hora. Vai de 2 anos atrás a 1 mês à frente, e uma data inválida diz o motivo. Não muda o mês nem a fatura: quem manda é `mes`. Em outro dia, a compra fica só com o dia, sem hora, e a conta fica ao meio-dia, porque o banco de dados guarda só o instante dela. Compra importada do banco mantém a data do banco. Entrada, repasse e parcelado têm só o mês. `listar_lancamentos` devolve `data` (nula em quem não tem) e ordena por ela dentro do mês.
- `criar_assinatura` cadastra uma cobrança mensal com o código da tela Assinaturas (`editOps.addSubscription`), e cada fatura do cartão a soma sozinha a partir de `mes_inicio`, sem lançamento. `mes_inicio` é o mês do Aerarium: uma cobrança no dia do fechamento ou depois conta na fatura seguinte. O início guardado é o dia da cobrança que cai nessa fatura, pela regra do cartão. Sem `dia_cobranca`, vale o primeiro dia da fatura. `de_quem` só aceita `eu`, porque o app não tem assinatura de outra pessoa. Se já houver uma ativa com a mesma descrição, cartão e valor, responde `ja_existia: true` com os dados dela e não cria. Nos meses que já existem, abre a fatura do cartão que faltar. Fatura paga não muda: a resposta diz qual é e aponta em `primeira_fatura` a primeira em que ela entra. Sem `cartao_id`, aparece em Assinaturas e não entra em nenhum total, como no app.
- `listar_assinaturas` traz as ativas, com `cartao_id` opcional como filtro. `mes_inicio` nulo é uma antiga, que conta em todos os meses.
- `remover_assinatura` desliga pelo `id`, com `confirmacao: "pode remover"`, sem apagar o registro (`active = false`). Fatura paga mantém o total. Se ela já conta em fatura aberta de um mês que começou, recusa e diz qual, porque sairia de lá: o app não guarda o mês em que uma assinatura termina. Serve para desfazer uma criada errada antes de começar.
- `editar_cartao` corrige `nome`, `dia_fechamento` e `dia_vencimento` (1 a 31) de um cartão. Recebe `cartao_id`, `confirmado` e pelo menos um deles, muda só o que veio e devolve `antes`, `depois` e `avisos`. Não toca em lançamentos, faturas, assinaturas nem na ligação com a Pluggy. Os dias valem daqui pra frente, mas a data de vencimento que o app mostra é calculada pelo cadastro, então muda também nas faturas antigas. Os avisos dizem quando uma compra de hoje passa a cair em outra fatura, quando o cartão tem débito automático e quando ele importa compras do banco, porque a sincronização usa o fechamento para as faturas abertas. Sem logo ou cor escolhidos no app, os dois seguem o nome. No histórico, o nome tem só hash.
- `conta` representa Pix, boleto ou dinheiro. `entrada` representa renda. Ambas usam `eu`. Categorias são opcionais, só nas saídas. Para desfazer a categoria, edite com `categoria_id: null`.
- `repasse` com `pai` registra uma devolução mensal até o saldo da dívida, fora da renda. A dívida inclui as parcelas avulsas dele. O total da fatura soma sua parte, a do Pai e as de outras pessoas, inclusive quando a regra do banco atribui o restante ao Pai.
- O pagamento usa o ID de uma conta ou da fatura inteira. Os gatilhos cuidam da data, das parcelas e do congelamento. Não registre o pagamento como outro gasto.
- O MCP não altera compras em faturas pagas, sobras nem lançamentos de terceiros da lista. Assinatura não se edita pelo MCP: use o app. Em `listar_lancamentos`, cada parcela vem com `tipo: "parcela"`, o `id` do parcelado (o mesmo em todos os meses) e `parcela` com `atual`, `total`, `nao_pagas` e `valor_nao_pago`, nos meses que existem. Assinaturas entram nos totais, sem aparecer nessa listagem: veja `listar_assinaturas`. Recarregue o app para atualizar dados em cache.

## Segurança e recuperação

`mcp-tokens` valida a sessão Supabase do app. `mcp` aceita somente o PAT. O gateway usa `verify_jwt = false` nessas funções porque cada uma verifica sua credencial. O PAT leva um UUID aleatório como seletor e salt, mais 32 bytes aleatórios. A verificação compara o SHA-256 do token completo em tempo constante, inclusive com um digest fictício para seletores ausentes.

O servidor usa a conexão interna do Supabase. Para acessar finanças, troca o papel da transação para `authenticated`, define o dono verificado e filtra por ele com RLS. As tabelas privadas de tokens, limites e auditoria ficam fora da API. A linha do token serializa revogação e reenvios. Alteração, comprovante e auditoria são gravados na mesma transação. O histórico inclui horário, ID do token, operação, nomes dos campos, resultado e retratos das alterações. Textos livres têm só hash. O histórico autenticado acompanha a conta. Falhas anônimas expiram após sete dias, contadores antigos após um dia.

O limite por minuto é de 60 chamadas por token e 120 por IP. HTTP 401 indica falha de autenticação, 403 indica origem ou transporte recusado e 429 indica limite atingido. Use somente atrás do gateway confiável do Supabase. Confirme no desenvolvimento que o gateway sobrescreve `CF-Connecting-IP` ou acrescenta o endereço correto ao final de `X-Forwarded-For`. IPs ausentes compartilham um limite. O banco recebe só o hash do identificador do limite.

A remoção MCP marca `removed_at`. Para recuperar, o dono confere o ID no comprovante ou em `private.mcp_audit` e, no SQL Editor do ambiente correto, limpa a marca pelo par dono e ID. Exemplo para uma compra em fatura aberta, com marcadores para substituir.

```sql
update public.invoice_expenses e set removed_at = null
where e.user_id = '<UUID_DO_DONO>' and e.id = '<UUID_DA_COMPRA>'
  and e.removed_at is not null
  and exists (select 1 from public.invoices i where i.id = e.invoice_id
    and i.user_id = e.user_id and not i.paid)
returning e.id;
```

Para contas use `public.bills`, para entradas e repasses use `public.incomes`, com os mesmos filtros de dono, ID e marca, sem o filtro de fatura. Para um parcelado use `public.installment_plans`, também sem ele, e confira antes se nenhuma fatura do período foi paga depois da remoção. A exclusão definitiva do registro pai pelo app, como apagar o mês, continua seguindo as cascatas do banco.

## Testar e aprovar a publicação

1. Com Docker, rode `npm run local`. Se o banco local já existia, rode `npx supabase migration up --local` em outro terminal. Se o processo das funções já estava rodando antes da instalação, reinicie-o com `npx supabase functions serve`.
2. Rode `npm run test:mcp` para os testes com contas e uma Pluggy fictícias e rollback no PostgreSQL local. Rode `npm run check`. Confira a tela e o cliente com um token de leitura. Revogue o token após o teste.
3. Com o desenvolvimento reativado e o CLI vinculado a `idvbrfbudoxvubxpqdzs`, configure `MCP_APP_ORIGIN` nos secrets do desenvolvimento com a origem exata da interface de teste. Depois execute `npm run db:dev`. Repita a validação com dados fictícios. A origem padrão em produção é `https://aerarium-delta.vercel.app`. Clientes MCP sem Origin funcionam por padrão. Para clientes com Origin, configure `MCP_ORIGINS` com origens HTTPS exatas separadas por vírgula, sem caminho. Nunca use curinga.
4. Só após sua aprovação visual e funcional, **o dono** executa `npm run db:prod`, revisa as migrations pendentes e confirma a aplicação antes das funções. O comando publica também as demais funções do projeto. Confira que o vínculo voltou ao desenvolvimento. Só depois aprove a integração em `main`, que publica a interface na Vercel.
