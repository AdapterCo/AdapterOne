# Adapter One — aceite, rastreabilidade e matriz de testes
DOCUMENTO-MESTRE.md é a fonte de verdade e BACKLOG.json é seu espelho estruturado (317 requisitos, 41 grupos). Os IDs permanecem estáveis. Cada grupo possui fase, módulo e aceite declarado. Não eliminar requisito por ser futuro, condicionado, complexo ou indisponível. Critério de aceite específico deve complementar o do grupo.
## Estados
PENDENTE_VALIDACAO_COMERCIAL (status inicial, inclusive funcionalidades demonstradas apenas em protótipo); EM_IMPLEMENTACAO; BLOQUEADO (motivo, responsável/dependência, solução simulada segura, data de revisão); IMPLEMENTADO_AGUARDANDO_ACEITE; CONCLUIDO (evidência testada na plataforma/segmento previsto, aprovação quando exigida). Nunca marque CONCLUIDO apenas por haver uma tela, mock, endpoint, migração ou teste unitário. Mudança de escopo exige ADR e autorização do proprietário. Alterações em DMR/BACKLOG devem manter IDs correspondentes.
## Registro obrigatório em tarefas/PRs
IDs afetados, fase/módulo, comportamento esperado, autorização/privacidade/impacto financeiro, arquivos, migrations e rollback, casos de teste, evidência de execução, bloqueios e critérios de aceite. Se um ID contém várias características, todas precisam evidência antes de concluir. Não trocar a lista de 317 itens por resumos.
## Matriz de testes transversais
| Teste | Aceite obrigatório |
|---|---|
| Identidade e tenant (GUAUTH/PLAT/STAFF/DEV) | Duas empresas, múltiplas filiais, usuário/terminal revogado, perfil sem permissão, IDOR e RLS/worker/pool. Nenhum acesso cruzado. |
| Preço e estoque (CAT/PRICE/INV/KSEL/POS) | Preço adulterado, cupom concorrente, regra/virada de horário, reserva simultânea, cancelamento idempotente, perda/transferência, variantes e unidades. |
| Pedido (KEND/POS/OFF) | Vendas suspensas, carrinho, confirmação, recibo não reconhecido, reinício, desduplicação e cancelamento seguro. |
| Financeiro (PAY/PMETH/PROV/GUFIN) | Double click, timeout com aprovação tardia, crash antes/depois da chamada, divergência valor/recebedor, replay de webhook, recusa, desconhecido, estorno parcial/total conforme capacidade e conciliação. Nenhum retry inseguro. |
| Fiscal e produção (FISC/KDS) | Falha de fiscal/recibo não muda pagamento; ticket único por estação, retry de impressão, fila/TV e recuperação. |
| Windows/Android, periféricos (PERI/PERX/DEV) | Testes físicos por SO/modelo; scanner, impressora offline, Pin Pad homologado, revogação e kiosk/atualização enquanto pagamento pendente. |
| Finance/relatórios/loyalty (FIN/ANA/LOY/BUY/INS) | Ledgers consistentes, totais verificáveis, custo/recebível separado de liquidação, exportação escopada e pontos sem duplicação. |
| Integrações e IA (API/EXT/AI/MKT) | Token escopado, replay/dedup, timeout, opt-out, expiração de arquivos, prompt injection, isolamento e ausência de ações financeiras autônomas. |
| SaaS/Guard/infra (SAAS/SUP/INF/PLAN/WL) | Entitlement backend, suspensão segura, acesso JIT, backup/restore, supply chain, scans, pentest, incidentes, franquia sem fuga de tenant. |
## Gate comercial
Validação em ambientes de homologação separados, no hardware real, com credenciamento por empresa/filial, sem simulador nem payload de cartão. Formalizar aquisição/contrato do fornecedor, revisão fiscal por atividade/localidade, avaliação de escopo PCI e privacidade, autorização do piloto, operação e suporte. Não afirmar homologação/aprovação inexistente.
