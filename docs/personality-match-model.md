# Incluna — modelo de semelhança entre respostas

## Objetivo e limites

O motor mede **o quanto as respostas públicas de duas pessoas se parecem**. Ele não estima atração, compatibilidade afetiva, probabilidade de match ou sucesso de relacionamento.

O cálculo é executado localmente no frontend, depois de receber o perfil próprio e a projeção pública autorizada do perfil candidato. Não consulta campos privados e não exige mudanças no banco de dados.

Somente três categorias participam da medição:

1. **Objetivos:** “O que procura” e “Tipo de relacionamento”.
2. **Signos:** signo ocidental e zodíaco chinês.
3. **Personalidade:** sistemas tipológicos listados abaixo.

Aparência, demais campos de Lifestyle, escolaridade, hábitos e estado de relacionamento não entram no cálculo. Continuam disponíveis no perfil e nos filtros.

## Fórmula geral

Cada categoria recebe o mesmo peso:

`Semelhança geral = média(Objetivos, Signos, Personalidade)`

- Cada categoria é calculada separadamente antes da média geral.
- Uma categoria sem respostas comparáveis é omitida, nunca convertida em 0%.
- A medição geral só é exibida quando existem dados comparáveis em **pelo menos duas das três categorias**.
- A interface informa quantas categorias contribuíram para o resultado (por exemplo, “2 de 3 categorias disponíveis”).
- Percentuais são arredondados para números inteiros.

Isso impede que Personalidade domine o resultado apenas porque contém mais campos.

## Objetivos

Cada campo é comparado por igualdade, sem tentar interpretar intenções:

- 100%: respostas iguais.
- 0%: respostas diferentes.
- Sem indicador: alguma resposta está ausente, privada, vazia, “Don't know” ou “Prefer not to say”.

A nota de Objetivos é a média dos campos disponíveis (no máximo dois).

## Signos

Esta categoria representa semelhança entre as classificações astrológicas informadas, não compatibilidade astrológica. É recreativa e não possui validação científica.

### Signo ocidental

A resposta é descrita por elemento e modalidade:

- Mesmo elemento: 100 pontos para esse componente; elemento diferente: 0.
- Mesma modalidade: 100 pontos para esse componente; modalidade diferente: 0.
- Resultado: 70% do componente elemento + 30% do componente modalidade.
- Mesmo signo resulta em 100%.

Exemplos: Áries–Leão = 70%; Áries–Câncer = 30%; Áries–Gêmeos = 0%.

### Zodíaco chinês

- Mesmo animal: 100%.
- Animais diferentes na mesma tríade tradicional: 50%.
- Demais combinações: 0%.

As antigas regras de “amigos secretos” e oposição foram removidas porque descrevem compatibilidade astrológica tradicional, não semelhança entre as respostas.

A nota de Signos é a média dos dois sistemas disponíveis.

## Personalidade

A categoria usa famílias de sistemas para reduzir a contagem repetida de modelos relacionados. Cada família disponível tem o mesmo peso na média da Personalidade.

1. **Tipologias cognitivas:** média dos indicadores MBTI, Socionics e Jung clássico que estiverem disponíveis.
   - MBTI e Socionics: proporção de letras iguais.
   - Jung clássico: mesma função cognitiva = 100%; mesma família (N/S/T/F) com orientação diferente = 50%; família diferente = 0%.
2. **Big Five:** SLOAN e os traços individuais Big Five formam uma única família.
   - SLOAN: proporção de letras iguais.
   - Cada traço: mesmo nível = 100%; níveis adjacentes (Low/Medium/High) = 50%; extremos = 0%.
   - Se SLOAN e traços individuais estiverem disponíveis, a pontuação da família é a média entre a nota SLOAN e a média dos traços. Assim, cinco campos individuais não valem cinco vezes mais que SLOAN.
3. **Eneagrama:** média dos indicadores disponíveis de tipo/asa, Instinctual Variant e Tritype.
   - Eneagrama: tipo central = 70 pontos; mesma asa = 30 pontos.
   - Instinctual Variant: mesma ordem = 100%; dupla invertida = 75%; um instinto em comum = 25%.
   - Tritype: proporção de números compartilhados, sem considerar a ordem.
4. **Alinhamento:** eixo de ordem (Lawful/Neutral/Chaotic) = 50 pontos e eixo moral (Good/Neutral/Evil) = 50 pontos. “True Neutral” representa Neutral/Neutral.
5. **Temperamentos:** igualdade exata = 100%; respostas diferentes = 0%.

Famílias sem respostas comparáveis são omitidas. A nota de Personalidade é a média das famílias disponíveis. Essas tipologias não são diagnósticos nem medidas psicométricas equivalentes; agrupá-las reduz a duplicação, mas não transforma o resultado em uma avaliação psicológica validada.

## Recomendações

Quando a nota geral está disponível, a ordenação prioriza a maior semelhança geral. Em seguida, considera a quantidade de categorias com dados e a quantidade de indicadores comparáveis. Se só uma categoria estiver disponível, o perfil continua elegível, mas não recebe nota geral e fica depois dos perfis com medição geral.

A ordenação não exclui ninguém da descoberta e não transforma diferença em incompatibilidade.

## Privacidade e dados insuficientes

O cálculo recebe somente as respostas do próprio usuário e os dados públicos autorizados do outro perfil. Campos privados, ausentes, vazios, desconhecidos ou com preferência de não responder são ignorados. Nenhum campo privado é inferido.

## Testes

A suíte automatizada cobre as três categorias, médias com duas categorias, ausência de nota geral com apenas uma categoria, respostas ausentes/desconhecidas, e os critérios de ordenação das recomendações (nota geral, cobertura de categorias e quantidade de indicadores). Também verifica que campos fora do escopo não entram no cálculo.

Executar na pasta do frontend:

```powershell
npm run test:compatibility
```
