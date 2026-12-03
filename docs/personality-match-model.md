# Incluna — modelo de compatibilidade

## Escopo

O motor executa localmente, no frontend, depois de receber o perfil próprio e os dados públicos autorizados do perfil candidato. Ele não consulta campos privados nem precisa de uma pontuação geral.

Somente três grupos participam dos cálculos:

1. Objetivos: “O que procura” e “Tipo de relacionamento”.
2. Signos: signo ocidental e zodíaco chinês.
3. Personalidade: os sistemas de tipologia para os quais há uma regra explícita abaixo.

Aparência, Lifestyle (exceto os dois campos de signos), escolaridade, hábitos e estado de relacionamento não participam. Continuam disponíveis no perfil e nos filtros.

## Objetivos

Cada campo é comparado exclusivamente por igualdade, sem interpretação entre respostas:

- 100%: respostas iguais.
- 0%: respostas diferentes.
- Sem indicador: alguma resposta está ausente, privada ou marcada como desconhecida.

## Signos

Os dois sistemas são indicadores separados e recreativos. As regras representam convenções astrológicas tradicionais, não evidência científica de compatibilidade.

### Signo ocidental

- Elemento: mesmo elemento = 100; elementos tradicionalmente associados (fogo/ar ou terra/água) = 75; demais combinações = 25.
- Modalidade: mesma modalidade = 100; modalidade diferente = 50.
- Resultado: 70% do elemento + 30% da modalidade.

### Zodíaco chinês

- Mesmo grupo de tríade tradicional = 100.
- Par de “amigos secretos” tradicional = 85.
- Par de oposição/conflito tradicional = 0.
- Demais combinações = 50.
- Mesmo animal = 100.

## Personalidade

As porcentagens são medidas transparentes de semelhança entre respostas tipológicas. Não são diagnóstico, avaliação clínica ou previsão de atração, estabilidade ou sucesso de relacionamento.

- MBTI: proporção de letras iguais nas quatro dimensões.
- Big Five (SLOAN): proporção de letras iguais nas cinco dimensões. É relacionado ao Big Five e não deve ser interpretado como evidência independente dos cinco indicadores abaixo.
- Cinco dimensões Big Five: Low/Medium/High recebem 100 para o mesmo nível, 50 para níveis adjacentes e 0 para extremos opostos.
- Eneagrama: tipo central vale 70 pontos e asa igual vale 30.
- Socionics: proporção de letras iguais nas três posições.
- Alignment: eixo de ordem (Lawful/Neutral/Chaotic) vale 50 e eixo moral (Good/Neutral/Evil) vale 50.
- Instinctual Variant: mesma ordem vale 100; mesma dupla invertida vale 75; apenas um instinto compartilhado vale 25.
- Tritype: proporção de números compartilhados, sem considerar a ordem.
- Temperamentos: igualdade exata.
- Classic Jungian: mesma função cognitiva vale 100; mesma família (N/S/T/F) com orientação diferente vale 50; demais combinações valem 0.

Essas regras são heurísticas simples de semelhança estrutural, não fórmulas validadas de compatibilidade psicológica. Big Five e SLOAN são relacionados e sobrepostos; não devem ser somados como se fossem evidências independentes.

## Recomendações

Os perfis são ordenados primeiro pela quantidade de indicadores calculáveis e depois pela quantidade de correspondências completas (100%). Não existe soma de porcentagens nem nota geral, inclusive para a ordenação. Empates são resolvidos pelo identificador do perfil. Diferenças não excluem perfis da descoberta.

## Privacidade e dados insuficientes

O cálculo recebe somente os dados do próprio usuário e a projeção pública do outro perfil. Ausências, valores privados, vazios, “Don't know” e “Prefer not to say” são ignorados. Nenhuma porcentagem é gerada sem duas respostas válidas.

## Testes

Executar no frontend:

```powershell
npm run test:compatibility
```
