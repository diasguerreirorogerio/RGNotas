import { describe, expect, it } from 'vitest';
import { REGEX_CHAVE_ACESSO_NFSE } from './chave-acesso.js';

const ANTIGA = '21113002200574753000100000000000146726037032711025';
const CNPJ_ALFA = `21113002212ABC345DE0100${'0'.repeat(27)}`;
const NOVA = `52145071236571125000119${'0'.repeat(12)}1261200001A7Z34`;

describe('REGEX_CHAVE_ACESSO_NFSE', () => {
  it.each([
    [ANTIGA, 'formato antigo, só dígitos'],
    [CNPJ_ALFA, 'CNPJ alfanumérico (posições 10–23)'],
    [NOVA, 'série + código aleatório com letras (NT 009 v1.02, item 2.17)'],
  ])('aceita %s (%s)', (chave) => {
    expect(REGEX_CHAVE_ACESSO_NFSE.test(chave)).toBe(true);
  });

  it.each([
    ['', 'vazia'],
    [ANTIGA.slice(1), '49 posições'],
    [`${ANTIGA}0`, '51 posições'],
    [`211130023${'0'.repeat(41)}`, 'tpInsc 3'],
    [`21113002112ABC345DE0100${'0'.repeat(27)}`, 'letras num CPF (tpInsc 1)'],
    [NOVA.toLowerCase(), 'letras minúsculas'],
    [`${NOVA.slice(0, 40)}A${NOVA.slice(41)}`, 'letra na série'],
    [`${NOVA.slice(0, 49)}X`, 'letra no DV'],
  ])('recusa "%s" (%s)', (chave) => {
    expect(REGEX_CHAVE_ACESSO_NFSE.test(chave)).toBe(false);
  });
});
