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
import { create, edit, pay, remove, insertEntry, changeEntry } from './write.ts'

type Result = { data: unknown; before?: unknown; after?: unknown }
const guidance =
  'Valores em centavos inteiros. Confirme com o usuário valor, descrição, cartão (se houver) e mês antes de lançar, editar, marcar como pago ou remover. Nunca remova sem ouvir "pode remover".'
function tool<T extends z.ZodObject>(
  scope: Scope,
  description: string,
  schema: T,
  handler: (sql: Tx, user: string, input: z.output<T>) => Promise<Result>,
) {
  const properties = Object.keys(schema.shape)
  return {
    scope,
    properties,
    spec: {
      description: description + ' ' + guidance,
      inputSchema: z.toJSONSchema(schema, { io: 'input' }),
      annotations: {
        readOnlyHint: scope === 'read',
        destructiveHint: scope === 'delete',
        openWorldHint: false,
      },
    },
    parse(args: unknown) {
      const result = schema.safeParse(args)
      if (!result.success) {
        const field = result.error.issues[0].path[0]
        throw new InputError(
          typeof field === 'string' && properties.includes(field)
            ? 'Confira o campo ' + field + '.'
            : 'Confira os campos e remova parâmetros extras.',
        )
      }
      const input = result.data
      return {
        input,
        run: (sql: Tx, user: string) => handler(sql, user, input),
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
    'Compras individuais, contas, entradas, sobras e repasses. Filtre por mês, cartão, categoria ou pessoa. Página inicial 1.',
    filters,
    async (s, u, i) => ({ data: await entries(s, u, i) }),
  ),
  faturas: tool(
    'read',
    'Total por fatura, situação e divisão entre eu, Pai e outras pessoas.',
    period,
    async (s, u, i) => ({ data: await invoices(s, u, i) }),
  ),
  criar_lancamento: tool(
    'write',
    'Compra exige cartao_id e de_quem eu ou pai. Conta ou entrada usa eu. Devolução do Pai usa repasse e pai. Nunca lance pagamento de fatura como gasto. Use mês cadastrado.',
    create,
    insertEntry,
  ),
  editar_lancamento: tool(
    'write',
    'Altere valor, descrição, categoria ou de_quem de uma compra. Conta aceita valor, descrição e categoria. Entrada aceita valor e descrição. Repasse aceita descrição.',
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
    'Marque o lançamento como removido, mantendo o registro recuperável. Exige confirmação literal.',
    remove,
    (s, u, i) => changeEntry(s, u, i, 'remove'),
  ),
}
export function findTool(name: unknown) {
  if (typeof name === 'string' && Object.hasOwn(tools, name))
    return tools[name as keyof typeof tools]
}
