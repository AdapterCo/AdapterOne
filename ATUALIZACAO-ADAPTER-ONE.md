# Adapter One — Atualizacao consolidada
Este pacote reúne o Documento Mestre (317 requisitos, 41 grupos), o backlog estruturado, instruções Codex, dez documentos técnicos e o Design System de frontend mais recente (Manager, POS, Kiosk).
- O nome comercial oficial do projeto é Adapter One; a pasta física pode permanecer adapter-totem-v2.
- A especificação de frontend atualizada está em docs/05-frontend.md; a prévia interativa em docs/prototipo-frontend/Adapter-One-Preview.html. A prévia é demonstração, sem pagamento real ou persistência.
- README-ADAPTER-ONE.md: referência do kit original, não necessariamente a descrição atual do código instalado.
- Se BACKLOG-ADAPTER-ONE-REFERENCIA.json existir, o instalador preservou seu BACKLOG.json local porque difere da versão oficial. O Codex deve reconciliar por ID sem perder status, notas e evidências.
- O instalador não substitui código de aplicação, package.json, arquivos de configuração, .env, .git, banco de dados, migrations ou README.md existente. Arquivos de documentação conflitantes são copiados para .adapter-one-update-backups antes de substituir. Não commitar backups; revisar alterações e fazer merge consciente de instruções locais.
- Não foram validados Pin Pad/TEF real, homologação, fiscal ou segurança de produção. Não conectar o simulador a pagamentos reais.
