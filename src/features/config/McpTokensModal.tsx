import { Button, Input } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  createToken,
  listTokens,
  revokeToken,
  type Scope,
} from '../../data/mcpTokens'
import { CheckField } from '../../ui/controls'
import { Modal } from '../../ui/Modal'

const permissions: Record<Scope, string> = {
  read: 'Consultar dados',
  write: 'Criar, editar e marcar como pago',
  delete: 'Remover lançamentos',
}
const options = Object.keys(permissions) as Scope[]
const date = (value: string) => new Date(value).toLocaleDateString('pt-BR')
const url = import.meta.env.VITE_SUPABASE_URL + '/functions/v1/mcp'

export function McpTokensModal({
  userId,
  onClose,
}: {
  userId: string
  onClose: () => void
}) {
  const tokens = useQuery({
    queryKey: ['mcp-tokens', userId],
    queryFn: listTokens,
    retry: false,
    staleTime: 0,
  })
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<Scope[]>(['read'])
  const [days, setDays] = useState('30')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [secret, setSecret] = useState('')
  const [copied, setCopied] = useState(false)
  const [armed, setArmed] = useState('')
  const run = async (action: () => Promise<void>) => {
    setError('')
    setBusy(true)
    try {
      await action()
      setArmed('')
      void tokens.refetch()
    } catch {
      setError(
        'Não consegui confirmar a alteração. Confira a lista antes de tentar de novo.',
      )
    } finally {
      setBusy(false)
    }
  }
  const create = () =>
    run(async () => {
      const value = await createToken(name.trim(), scopes, Number(days) || null)
      setSecret(value)
      setCopied(false)
      setName('')
      setScopes(['read'])
      setDays('30')
    })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      setError('')
    } catch {
      setError('Selecione o token e copie manualmente.')
    }
  }
  return (
    <Modal
      title={secret ? 'Guarde seu token' : 'Acesso por IA'}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onPress={onClose}>
            Fechar
          </Button>
          {secret ? (
            <Button onPress={copy}>
              {copied ? 'Copiado' : 'Copiar token'}
            </Button>
          ) : (
            <Button
              onPress={create}
              isDisabled={
                busy ||
                !name.trim() ||
                !scopes.length ||
                tokens.isPending ||
                tokens.isError
              }
            >
              Criar token
            </Button>
          )}
        </>
      }
    >
      <div className="mcp-panel">
        {secret ? (
          <>
            <p>
              Ele só aparece agora. Guarde em um lugar seguro e cole no campo de
              autorização do cliente MCP. Não envie pelo chat.
            </p>
            <code className="mcp-value">{secret}</code>
          </>
        ) : (
          <>
            <p>
              Use um token por assistente. Quem tiver o token pode usar as
              permissões que você escolher.
            </p>
            <div className="field">
              <label htmlFor="mcp-name">Nome do assistente</label>
              <Input
                id="mcp-name"
                value={name}
                autoComplete="off"
                maxLength={60}
                placeholder="Ex. Lume"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="mcp-days">Validade</label>
              <select
                id="mcp-days"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              >
                {[7, 30, 90, 365, 0].map((d) => (
                  <option key={d} value={d}>
                    {d ? d + ' dias' : 'Sem vencimento'}
                  </option>
                ))}
              </select>
            </div>
            <fieldset>
              <legend>Permissões</legend>
              {options.map((scope) => (
                <CheckField
                  key={scope}
                  label={permissions[scope]}
                  checked={scopes.includes(scope)}
                  onChange={(on) =>
                    setScopes(
                      on
                        ? [...scopes, scope]
                        : scopes.filter((s) => s !== scope),
                    )
                  }
                />
              ))}
            </fieldset>
            {!scopes.length && (
              <p role="status">Escolha ao menos uma permissão.</p>
            )}
            {tokens.isPending ? (
              <p>Buscando tokens…</p>
            ) : tokens.isError ? (
              <p role="alert">
                Não consegui buscar seus tokens.{' '}
                <Button
                  variant="secondary"
                  onPress={() => void tokens.refetch()}
                >
                  Tentar de novo
                </Button>
              </p>
            ) : (
              tokens.data.length > 0 && (
                <section aria-label="Seus tokens">
                  <h3>Seus tokens</h3>
                  {tokens.data.map((item) => {
                    const expired =
                      item.expires_at &&
                      Date.parse(item.expires_at) <= tokens.dataUpdatedAt
                    return (
                      <div className="mcp-token" key={item.id}>
                        <div>
                          <strong>{item.name}</strong>
                          <small>
                            {item.scopes.map((s) => permissions[s]).join(' · ')}
                          </small>
                          <small>
                            Criado em {date(item.created_at)} ·{' '}
                            {item.last_used_at
                              ? 'Último uso em ' + date(item.last_used_at)
                              : 'Sem uso'}
                          </small>
                          <small>
                            {item.revoked_at
                              ? 'Revogado em ' + date(item.revoked_at)
                              : item.expires_at
                                ? (expired ? 'Venceu em ' : 'Vence em ') +
                                  date(item.expires_at)
                                : 'Sem vencimento'}
                          </small>
                        </div>
                        {!item.revoked_at && !expired && (
                          <Button
                            size="sm"
                            variant="danger-soft"
                            isDisabled={busy}
                            onPress={() =>
                              armed === item.id
                                ? void run(async () => {
                                    await revokeToken(item.id)
                                  })
                                : setArmed(item.id)
                            }
                          >
                            {armed === item.id ? 'Confirmar' : 'Revogar'}
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </section>
              )
            )}
          </>
        )}
        <div className="field">
          <span>Endereço MCP</span>
          <code className="mcp-value">{url}</code>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
