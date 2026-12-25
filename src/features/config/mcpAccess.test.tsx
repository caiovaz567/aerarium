import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderApp } from '../../test/renderApp'

const api = vi.hoisted(() => ({
  mcpEnabled: vi.fn(),
  listTokens: vi.fn(async () => []),
}))
vi.mock('../../data/mcpTokens', async (original) => ({
  ...(await original<typeof import('../../data/mcpTokens')>()),
  ...api,
}))

beforeEach(() => {
  api.mcpEnabled.mockReset()
})

describe('Acesso por IA', () => {
  it('o dono vê e abre', async () => {
    api.mcpEnabled.mockResolvedValue(true)
    renderApp('/config?aba=conta')
    fireEvent.click(
      await screen.findByRole('button', { name: /Acesso por IA/ }),
    )
    expect(await screen.findByLabelText('Nome do assistente')).toBeVisible()
  })

  it.each([
    ['outra pessoa', () => Promise.resolve(false)],
    ['sem resposta do servidor', () => Promise.reject(new Error('offline'))],
  ])('não aparece: %s', async (_, answer) => {
    api.mcpEnabled.mockImplementation(answer)
    const { client } = renderApp('/config?aba=conta')
    await waitFor(() =>
      expect(client.getQueryState(['mcp-enabled', 'u1'])?.fetchStatus).toBe(
        'idle',
      ),
    )
    expect(api.mcpEnabled).toHaveBeenCalled()
    expect(screen.queryByText('Acesso por IA')).not.toBeInTheDocument()
    expect(screen.queryByText('Integrações')).not.toBeInTheDocument()
  })
})
