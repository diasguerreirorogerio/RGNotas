import { customerColumnFor, readCustomerRow } from './customer-sheet';

describe('customer spreadsheet', () => {
  it('recognises the common header spellings', () => {
    expect(customerColumnFor('CPF/CNPJ')).toBe('documento');
    expect(customerColumnFor('Razão Social')).toBe('nome');
    expect(customerColumnFor('E-mail')).toBe('email');
    expect(customerColumnFor('Endereço')).toBe('logradouro');
    expect(customerColumnFor('Código do Município')).toBe('codigoMunicipio');
    expect(customerColumnFor('Inscrição Estadual')).toBe('inscricaoEstadual');
    expect(customerColumnFor('Telefone')).toBeUndefined();
  });

  it('reads a customer with the address and fixes what Excel changes', () => {
    expect(
      readCustomerRow({
        documento: '1.222.333/0001-28',
        nome: '  Acme   Ltda ',
        email: 'financeiro@acme.test',
        logradouro: 'Rua A',
        numero: '10',
        bairro: 'Centro',
        cep: '1310100',
        cidade: 'São Paulo',
        codigoMunicipio: '3550308',
        uf: 'sp',
        indicadorIe: 'Contribuinte',
        inscricaoEstadual: '110042490114',
      }),
    ).toEqual({
      ok: true,
      customer: {
        taxId: '01222333000128',
        name: 'Acme Ltda',
        email: 'financeiro@acme.test',
        address: {
          street: 'Rua A',
          number: '10',
          complement: null,
          district: 'Centro',
          zip: '01310100',
          cityCode: '3550308',
          city: 'São Paulo',
          state: 'SP',
        },
        indIeDest: 1,
        stateRegistration: '110042490114',
      },
    });
  });

  it('puts back the zero of a CPF and leaves the optional fields out', () => {
    expect(readCustomerRow({ documento: '4127358068', nome: 'Ana' })).toEqual({
      ok: true,
      customer: { taxId: '04127358068', name: 'Ana', email: null },
    });
    expect(
      readCustomerRow({
        documento: '529.982.247-25',
        nome: 'Maria',
        indicadorIe: 'Não contribuinte',
      }),
    ).toMatchObject({ ok: true, customer: { indIeDest: 9 } });
  });

  it('lists every problem, and asks for the whole address once a part is there', () => {
    expect(
      readCustomerRow({
        documento: '123',
        email: 'sem-arroba',
        cidade: 'Goiânia',
        cep: '12',
        indicadorIe: 'talvez',
      }),
    ).toEqual({
      ok: false,
      errors: [
        { field: 'documento', code: 'invalid' },
        { field: 'nome', code: 'required' },
        { field: 'email', code: 'invalid' },
        { field: 'logradouro', code: 'required' },
        { field: 'numero', code: 'required' },
        { field: 'bairro', code: 'required' },
        { field: 'codigoMunicipio', code: 'required' },
        { field: 'uf', code: 'required' },
        { field: 'cep', code: 'invalid' },
        { field: 'indicadorIe', code: 'invalid' },
      ],
    });
  });
});
