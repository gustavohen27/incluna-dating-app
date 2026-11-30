# Princípios de desenvolvimento do Incluna

> Documento de orientação para evoluir o Incluna com segurança, simplicidade e baixo custo, especialmente durante o desenvolvimento com apoio de IA (vibe coding).

## Objetivo

Construir o Incluna para receber muitas funcionalidades ao longo do tempo sem transformar o código em um conjunto de recursos isolados, difíceis de manter ou perigosos de alterar.

A arquitetura deve crescer junto com o produto. Não devemos criar complexidade antecipada nem contratar infraestrutura avançada antes de existir uma necessidade real.

## Princípios obrigatórios

### 1. Modularidade e responsabilidades claras
- Cada módulo, arquivo, função ou componente deve ter uma responsabilidade compreensível.
- Evitar arquivos gigantes que concentrem funcionalidades sem relação.
- Separar responsabilidades quando isso reduzir acoplamento e facilitar testes.
- Não fragmentar excessivamente o código: a divisão deve trazer benefício concreto.

### 2. Segurança e privacidade consistentes
- Regras de autenticação, autorização, bloqueio, visibilidade, privacidade e exclusão de contas devem ser aplicadas de forma consistente em todos os caminhos do sistema.
- Antes de adicionar uma tela, endpoint, RPC, consulta ou integração, verificar se ela pode contornar regras de segurança já existentes.
- Não confiar apenas na interface para proteger dados; validar permissões no backend e no banco.
- Preservar os mecanismos já testados, salvo quando houver uma justificativa técnica clara para alterá-los.
- Nunca expor chaves secretas ou credenciais privilegiadas no cliente.

### 3. Reutilização antes de duplicação
- Antes de criar uma função ou componente, procurar se já existe algo que resolva parte do problema.
- Reutilizar funções existentes e ampliar seu escopo com cuidado, em vez de copiar lógica.
- Manter uma única fonte de verdade para regras críticas.
- Exemplo: a futura funcionalidade de adicionar fotos a perfis já criados deve reutilizar `upload_photo()` e a proteção de concorrência entre upload e exclusão de conta, evitando uma segunda implementação independente.

### 4. Crescimento gradual e econômico
- Preferir a solução mais simples que atenda corretamente à necessidade atual e não bloqueie expansões previsíveis.
- Não adotar microserviços, filas, caches, infraestrutura ou serviços pagos sem uma necessidade demonstrável.
- Considerar o plano gratuito e o orçamento disponível antes de recomendar upgrades ou ferramentas pagas.
- Quando houver limitações, explicar o risco e apresentar alternativas proporcionais.

### 5. Documentação das decisões
- Registrar decisões arquiteturais relevantes, especialmente quando afetarem segurança, privacidade, banco de dados, Storage, autenticação ou integrações.
- Documentar limitações conhecidas, dependências entre funcionalidades, procedimentos operacionais e como validar mudanças.
- Atualizar a documentação quando uma implementação mudar o comportamento descrito.

## Revisão obrigatória antes de cada funcionalidade

Antes de implementar uma funcionalidade nova ou alterar uma existente, avaliar:

1. **Integração:** como ela se conecta ao código, banco e fluxos atuais?
2. **Impacto:** quais funcionalidades existentes podem ser afetadas?
3. **Segurança e privacidade:** há risco de exposição, acesso indevido, bypass de permissões ou inconsistência?
4. **Duplicação:** já existe função, componente, tabela, política ou fluxo que possa ser reutilizado?
5. **Expansão futura:** a solução permite evoluções razoavelmente previsíveis sem exigir reconstrução?
6. **Testes:** como testar o comportamento normal, erros, permissões e casos extremos?
7. **Custo e complexidade:** existe uma alternativa mais simples e barata com segurança equivalente?

Se a mudança for ampla ou arriscada, primeiro mapear o estado atual e propor um plano pequeno, com etapas verificáveis. Não executar alterações destrutivas ou de banco de dados sem revisar os impactos.

## Fluxo de trabalho para vibe coding

Como parte do desenvolvimento é feita com auxílio de IA, a IA deve atuar como parceira técnica e revisora, não apenas como geradora de código.

- Primeiro entender o pedido e o comportamento atual.
- Inspecionar os arquivos e funções relevantes antes de propor alterações.
- Explicar em linguagem simples o que será mudado e por quê.
- Fazer mudanças pequenas e coerentes, evitando reescritas amplas sem necessidade.
- Não presumir que código gerado está correto: revisar, testar e conferir os resultados.
- Distinguir claramente o que foi implementado, o que foi testado e o que ainda é hipótese ou limitação.
- Após mudanças relevantes, registrar documentação e testes correspondentes.
- Não afirmar que uma operação foi concluída sem confirmação da ferramenta ou do teste.

## Fotos e visualização de perfis

- A futura funcionalidade de adicionar fotos a perfis já existentes deve aproveitar `upload_photo()` e a proteção de concorrência upload/exclusão já implementada.
- Decisões sobre URLs assinadas devem ser tratadas junto com a arquitetura completa de fotos e visualização de perfis, não como uma alteração isolada antecipada.
- Ao trabalhar nessa área, revisar em conjunto upload, leitura, visibilidade, bloqueio recíproco, exclusão, armazenamento, cache e expiração de URLs.
- Considerar que URLs assinadas emitidas antes de um bloqueio podem continuar funcionando até expirarem; dados já baixados ou copiados por terceiros não podem ser recolhidos.

## Regra de equilíbrio

O Incluna deve ser construído com qualidade suficiente para crescer, mas sem tentar resolver hoje problemas que ainda não existem. Priorizar segurança, clareza, manutenção e custo sustentável. Uma arquitetura boa é aquela que permite adicionar funcionalidades sem quebrar as anteriores — não necessariamente a mais sofisticada.

## Checklist resumido para novas tarefas

- [ ] Entendi como o fluxo atual funciona?
- [ ] Consultei os módulos e funções existentes?
- [ ] Identifiquei funcionalidades que podem ser afetadas?
- [ ] Revisei segurança e privacidade no backend/banco?
- [ ] Evitei duplicar regras ou lógica?
- [ ] Escolhi uma solução proporcional ao estágio e ao orçamento?
- [ ] Defini testes para sucesso, falha e permissões?
- [ ] Atualizei a documentação necessária?


## Regra obrigatória de testes essenciais e segurança

Testes essenciais não podem ser acumulados para uma auditoria futura.

- Toda alteração relevante deve ter seus testes de segurança e integridade definidos antes ou durante a implementação.
- Executar os testes essenciais assim que a parte correspondente estiver implementada.
- Incluir cenários positivos, negativos, autorização, isolamento entre contas, estados inativos/em exclusão, repetição e falhas parciais quando aplicáveis.
- Não marcar uma funcionalidade como concluída enquanto houver teste essencial pendente.
- Registrar no documento de auditoria os testes executados, resultado, ambiente, limitações e dados alterados (ou confirmação de rollback).
- Distinguir explicitamente teste SQL com claims simuladas de teste HTTP real com JWT; um não substitui o outro.
- Não repetir testes aprovados sem motivo. Reexecutar quando código, banco, permissões, configuração ou dependências relevantes mudarem.
- Corrigir vulnerabilidades encontradas durante a implementação antes de avançar para funcionalidades dependentes. Se uma correção exigir alteração de banco, apresentar o SQL e impacto antes da aplicação.
- Um aviso do Security Advisor não deve ser ignorado apenas porque a funcionalidade parece funcionar; avaliar a exposição e registrar a decisão técnica.
