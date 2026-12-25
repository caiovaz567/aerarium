import { useEffect } from 'react'
import { Link } from 'react-router'
import { Brand } from '../../ui/Brand'

/** Short privacy policy, open to anyone (no login). */
export function PrivacyPage() {
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  return (
    <main className="privacy">
      <div className="privacy-card">
        <Brand />
        <h2>Privacidade</h2>
        <p>
          O Aerarium guarda só o necessário pra funcionar. Aqui está o que, onde
          e como apagar.
        </p>

        <h3>O que o app guarda</h3>
        <ul>
          <li>
            Seu e-mail. Se você entrar com o Google, também o nome e a foto que
            o Google envia.
          </li>
          <li>
            O que você lança: meses, entradas, contas, cartões, faturas, gastos,
            parcelamentos e assinaturas.
          </li>
          <li>
            Seu usuário, se você escolher um, e as pessoas da sua lista. Quem te
            convida só te encontra digitando o seu usuário exato. Quem você
            convida vê seu usuário ou, sem ele, seu nome do Google ou parte do
            seu e-mail.
          </li>
        </ul>

        <h3>O que o app não guarda</h3>
        <ul>
          <li>
            Número de cartão, senha de banco ou dado de pagamento. O app nunca
            pede isso.
          </li>
          <li>
            Nada de anúncio nem rastreamento: sem cookies de propaganda e sem
            ferramentas de análise.
          </li>
        </ul>

        <h3>Onde fica</h3>
        <p>
          Os dados ficam no Supabase, num servidor em São Paulo, e o app é
          hospedado na Vercel. Cada pessoa só enxerga os próprios dados: o banco
          bloqueia o resto. No seu aparelho ficam só o login e uma cópia das
          telas pra abrir rápido. Seus números não ficam salvos nele.
        </p>

        <h3>Quem vê</h3>
        <p>
          Você escolhe com quem compartilhar. Se conectar uma IA por MCP, quem
          tiver o token pode usar as permissões que você marcou até ele vencer
          ou você revogar em Ajustes, na aba Conta. Confira como o serviço de IA
          trata os dados que recebe.
        </p>
        <p>
          Guardamos uma impressão digital do token e o histórico de uso,
          incluindo valores antes e depois de alterações. Lançamentos removidos
          pela IA ficam ocultos e podem ser recuperados enquanto o registro
          original existir.
        </p>

        <h3>Como levar ou apagar</h3>
        <p>
          Em Ajustes, "Baixar meus dados" baixa um arquivo com tudo. "Apagar
          minha conta e meus dados" apaga tudo na hora, sem volta. Cópias de
          segurança do servidor podem levar alguns dias pra sumir.
        </p>

        <p className="muted">Atualizada em 25 de dezembro de 2026.</p>
        <Link className="btn ghost" to="/">
          Voltar pro app
        </Link>
      </div>
    </main>
  )
}
