import { z } from 'npm:zod@4.1.12'
import type { Scope, Tx } from '../_shared/mcpSecurity.ts'
import {
  catalogs,
  summary,
  invoices,
  entries,
  filters,
  period,
  InputError,
} from './read.ts'
import {
  bill,
  billInput,
  readBill,
  readStatus,
  readSync,
  status,
  sync,
  syncInput,
  type BankGateway,
  type Context,
} from './bank.ts'
import { adjustTotal, totalInput } from './bankTotal.ts'
import { cardInput, editCard } from './card.ts'
import { createMonth, monthInput } from './month.ts'
import { convertInput, convertToPlan, createPlan, planInput } from './plan.ts'
import {
  createSubscription,
  endInput,
  endSubscription,
  listInput,
  listSubscriptions,
  subscriptionInput,
} from './subscription.ts'
import { create, edit, pay, remove, insertEntry, changeEntry } from './write.ts'

type Result = { data: unknown; before?: unknown; after?: unknown }
/** What to read from the bank before the transaction. */
type Prepare<T> = (
  sql: Tx,
  user: string,
  input: T,
  bank: BankGateway,
  scopes: Scope[],
) => Promise<{ ids: string[]; refresh: boolean; from: string | null }>
const guidance =
  'Valores em centavos inteiros. Confirme com o usuário valor, descrição, cartão (se houver) e mês antes de lançar, editar, marcar como pago ou remover. Nunca remova sem ouvir "pode remover".'
function tool<T extends z.ZodObject>(
  needed: Scope | Scope[],
  description: string,
  schema: T,
  handler: (
    sql: Tx,
    user: string,
    input: z.output<T>,
    context: Context,
  ) => Promise<Result>,
  prepare?: Prepare<z.output<T>>,
) {
  const properties = Object.keys(schema.shape)
  const scopes = [needed].flat()
  return {
    scopes,
    properties,
    usesBank: Boolean(prepare),
    spec: {
      description: description + ' ' + guidance,
      inputSchema: z.toJSONSchema(schema, { io: 'input' }),
      annotations: {
        readOnlyHint: scopes.every((scope) => scope === 'read'),
        destructiveHint: scopes.includes('delete'),
        openWorldHint: false,
      },
    },
    parse(args: unknown) {
      const result = schema.safeParse(args)
      if (!result.success) {
        const field = result.error.issues[0].path[0]
        throw new InputError(
          typeof field === 'string' && properties.includes(field)
            ? 'Confira o campo ' +
                field +
                (field.startsWith('dia_') ? ': use um dia de 1 a 31.' : '.')
            : 'Confira os campos e remova parâmetros extras.',
        )
      }
      const input = result.data
      return {
        input,
        run: (sql: Tx, user: string, context: Context) =>
          handler(sql, user, input, context),
        prepare: (sql: Tx, user: string, bank: BankGateway, scopes: Scope[]) =>
          prepare!(sql, user, input, bank, scopes),
      }
    },
  }
}

export const tools = {
  cadastros: tool(
    'read',
    'Cartões, contas conectadas, categorias e meses disponíveis.',
    z.strictObject({}),
    async (s, u) => ({ data: await catalogs(s, u) }),
  ),
  resumo_mensal: tool(
    'read',
    'Entradas, saídas e disponível do dono e dívida restante do Pai. Repasses não são renda.',
    period,
    async (s, u, i) => ({ data: await summary(s, u, i) }),
  ),
  listar_lancamentos: tool(
    'read',
    'Compras, parcelas, contas, entradas, sobras e repasses. data é o dia da compra ou da conta (nula nos outros). Uma parcela traz parcela (atual, total e o que falta pagar), e o id dela é o do parcelado, o mesmo em todos os meses. Filtre por mês, cartão, categoria ou pessoa. Página inicial 1.',
    filters,
    async (s, u, i) => ({ data: await entries(s, u, i) }),
  ),
  faturas: tool(
    'read',
    'Total por fatura, situação e divisão entre eu, Pai e outras pessoas. total_banco é o total do banco que vale na divisão, e origem_total diz se veio da pluggy ou é manual (ajustado ou digitado).',
    period,
    async (s, u, i) => ({ data: await invoices(s, u, i) }),
  ),
  listar_assinaturas: tool(
    'read',
    'Assinaturas ativas: o que é cobrado todo mês e já entra sozinho na fatura do cartão. mes_inicio nulo conta em todos os meses. Consulte antes de criar uma.',
    listInput,
    async (s, u, i) => ({ data: await listSubscriptions(s, u, i) }),
  ),
  status_pluggy: tool(
    'read',
    'Contas conectadas ao banco: cartão ligado, situação, última sincronização e erro. Se pedir reconexão, avise a pessoa e nunca peça a senha do banco.',
    z.strictObject({}),
    status,
    readStatus,
  ),
  fatura_banco: tool(
    'read',
    'Fatura de um cartão como está no banco, compra por compra, comparada com o que foi lançado: lancado, lancado_em_outro_mes, so_no_banco e so_no_aerarium. Só mostra, não grava as compras. O mes é o do Aerarium: confira o vencimento na resposta. parcelas_esperadas são calculadas, o banco ainda não mandou: diga isso e não some como compra confirmada. Diga sempre de quando é o dado (ultima_sincronizacao) e repasse os avisos. Não invente de quem é uma compra. Com origem_total manual, diga que o total foi ajustado à mão. Use sincronizar_antes apenas quando a pessoa pedir dados novos.',
    billInput,
    bill,
    readBill,
  ),
  sincronizar_pluggy: tool(
    'write',
    'Pede dados novos ao banco e importa com as regras do app, sem duplicar. Sem cartao_id nem conta_id, todas as contas. Pode levar até um minuto. Confirme antes quando a pessoa não pediu para sincronizar. Conte os erros e conflitos de cada conta.',
    syncInput,
    sync,
    readSync,
  ),
  ajustar_total_banco: tool(
    'write',
    'Corrige à mão o total do banco de uma fatura, quando o da Pluggy está atrasado. Só muda a divisão: não cria, edita nem remove lançamento, e o total da Pluggy fica guardado. Confirme antes o cartão, o mês e o total que a pessoa vê no app do banco, e nunca calcule esse total por conta própria. total null desfaz e volta ao da Pluggy. O ajuste sai sozinho quando o banco mandar o mesmo valor.',
    totalInput,
    adjustTotal,
  ),
  editar_cartao: tool(
    'write',
    'Corrige o cadastro de um cartão: nome, dia de fechamento ou dia de vencimento. Muda só o que for enviado, e nunca lançamentos, faturas já criadas nem a ligação com o banco. Os dias valem daqui pra frente. Confirme antes o cartão e os valores novos, mostre antes e depois e repasse os avisos.',
    cardInput,
    editCard,
  ),
  criar_mes: tool(
    'write',
    'Cria um mês como o app: copia contas e entradas do anterior, leva a sobra e abre uma fatura por cartão. Se houver meses faltando até ele, cria todos: diga quais ao confirmar. Se já existir, só avisa. De 12 meses atrás a 24 à frente. Só para conta, entrada ou compra única: para parcela use criar_parcelado.',
    monthInput,
    createMonth,
  ),
  criar_parcelado: tool(
    'write',
    'Compra parcelada no cartão, lançada uma vez: cada mês mostra a sua parcela sozinho, sem criar mês. Informe valor_parcela ou valor_total. Nunca lance as parcelas uma a uma em criar_lancamento. Antes, veja em listar_lancamentos se ela já não existe. Se já começou, use só as parcelas que faltam. Confirme também número de parcelas e mês da primeira.',
    planInput,
    createPlan,
  ),
  converter_em_parcelado: tool(
    ['write', 'delete'],
    'Troca uma compra ou conta lançada inteira por um parcelado: remove a antiga (recuperável) e cria o parcelado, ou não faz nada. Confira que o valor removido combina com o parcelado. Exige confirmação literal.',
    convertInput,
    convertToPlan,
  ),
  criar_assinatura: tool(
    'write',
    'Cadastra uma cobrança que se repete todo mês, como mensalidade ou streaming. Ela entra sozinha na fatura do cartão a partir de mes_inicio: não a lance também em criar_lancamento. É sempre do dono (eu). mes_inicio é o mês do Aerarium em que a primeira cobrança conta: depois do fechamento, é o seguinte. Veja antes em listar_assinaturas se ela já existe. Confirme também o mês de início e repasse os avisos.',
    subscriptionInput,
    createSubscription,
  ),
  remover_assinatura: tool(
    'delete',
    'Desliga uma assinatura pelo id de listar_assinaturas, sem apagar o registro. Fatura paga não muda. Se ela já conta em fatura aberta de um mês que começou, recusa e diz qual. Exige confirmação literal.',
    endInput,
    endSubscription,
  ),
  criar_lancamento: tool(
    'write',
    'Compra exige cartao_id e de_quem eu ou pai. Conta ou entrada usa eu. Devolução do Pai usa repasse e pai. Nunca lance pagamento de fatura como gasto, nem parcela (use criar_parcelado). Compra ou conta aceita data: ao lançar a partir da fatura do banco, mande a data do banco; sem ela, vale hoje. Use mês cadastrado ou, se a pessoa confirmar o mês novo, criar_mes_se_nao_existir: cria o mês (como criar_mes) e lança, ou não faz nada.',
    create,
    insertEntry,
  ),
  editar_lancamento: tool(
    'write',
    'Altere valor, descrição, categoria, data ou de_quem de uma compra. Conta aceita valor, descrição, categoria e data. A data não muda o mês nem a fatura. Entrada aceita valor e descrição. Repasse aceita descrição. Parcelado aceita descrição, categoria e de_quem, com um mes em que ele tem parcela, e muda em todos os meses: para outro valor, parcelas, cartão ou mês, remova e crie de novo.',
    edit,
    (s, u, i) => changeEntry(s, u, i, 'edit'),
  ),
  marcar_como_pago: tool(
    'write',
    'Pague a conta ou fatura inteira pelo ID, sem criar outro gasto. Não use o ID de uma compra.',
    pay,
    (s, u, i) => changeEntry(s, u, i, 'pay'),
  ),
  remover_lancamento: tool(
    'delete',
    'Marque o lançamento como removido, mantendo o registro recuperável. Tipo parcelado remove a compra toda, com as parcelas de todos os meses: diga isso ao confirmar. Exige confirmação literal.',
    remove,
    (s, u, i) => changeEntry(s, u, i, 'remove'),
  ),
}
export function findTool(name: unknown) {
  if (typeof name === 'string' && Object.hasOwn(tools, name))
    return tools[name as keyof typeof tools]
}
