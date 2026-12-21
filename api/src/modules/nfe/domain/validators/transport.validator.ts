import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import type { ValidationIssue } from '@/modules/fiscal-core/domain/ports/tax-validator.port';
import { isValidCnpj } from '@/shared/fiscal/cnpj';
import { isValidCpf } from '@/shared/fiscal/cpf';
import { isValidUf } from '@/shared/fiscal/uf';
import type { NfeDraft } from '../nfe-draft';
import { NFE_FREIGHT_MODES } from '../transport';
import { isAcceptedText } from './text-charset.validator';

/** `placa` of the layout (`TVeiculo`): old plates (AAA9999) and Mercosul (AAA9A99). */
const PLATE = /^([A-Z]{2,3}[0-9]{4}|[A-Z]{3,4}[0-9]{3}|[A-Z0-9]{7})$/;
const STATE_REGISTRATION = /^(ISENTO|[0-9]{2,14})$/;
/** `TDec_1203`: up to 12 integer digits and 3 decimals. */
const MAX_WEIGHT = 999_999_999_999.999;

const tooLong = (value: string | null | undefined, max: number): boolean =>
  !!value && value.length > max;

/**
 * The `transp` group: the freight mode is one of the table, the NFC-e has no freight, and the carrier,
 * the vehicle and the volumes fit the layout (CPF/CNPJ with check digits, IE, plate, weights). A
 * vehicle or a carrier with `modFrete` 9 makes no sense and is refused.
 */
export const transportValidator: PreSendValidator<NfeDraft> = {
  name: 'transport',
  validate(draft) {
    const transport = draft.transport;
    if (!transport) return [];
    const issues: ValidationIssue[] = [];
    const push = (field: string, code: string, message: string) =>
      issues.push({ field: `transport${field}`, code, message });

    if (!NFE_FREIGHT_MODES.includes(transport.modFrete))
      push(
        '.modFrete',
        'NFE_FREIGHT_MODE_INVALID',
        'The freight mode must be 0, 1, 2, 3, 4 or 9',
      );
    const hasData =
      !!transport.carrier || !!transport.vehicle || !!transport.volumes?.length;
    if (draft.model === 65 && (transport.modFrete !== 9 || hasData))
      push(
        '',
        'NFCE_TRANSPORT_NOT_ALLOWED',
        'The NFC-e has no freight: the mode is always 9 (no transport)',
      );
    if (draft.model === 55 && transport.modFrete === 9 && hasData)
      push(
        '.modFrete',
        'NFE_TRANSPORT_WITHOUT_FREIGHT',
        'Carrier, vehicle and volumes need a freight mode other than 9 (no transport)',
      );

    const { carrier, vehicle, volumes } = transport;
    if (carrier) {
      const { taxId } = carrier;
      if (
        taxId &&
        !(
          (taxId.length === 11 && isValidCpf(taxId)) ||
          (taxId.length === 14 && isValidCnpj(taxId))
        )
      )
        push(
          '.carrier.taxId',
          'TAX_ID_INVALID',
          'The carrier CPF or CNPJ is not valid',
        );
      if (
        carrier.stateRegistration &&
        !STATE_REGISTRATION.test(carrier.stateRegistration)
      )
        push(
          '.carrier.stateRegistration',
          'NFE_CARRIER_IE_INVALID',
          'The carrier state registration must be 2 to 14 digits or ISENTO',
        );
      if (carrier.state && !isValidUf(carrier.state))
        push('.carrier.state', 'UF_INVALID', 'The carrier state is not valid');
      if (carrier.name && carrier.name.length < 2)
        push(
          '.carrier.name',
          'NFE_CARRIER_NAME_INVALID',
          'The carrier name needs 2 to 60 characters',
        );
      for (const [key, value] of [
        ['name', carrier.name],
        ['address', carrier.address],
        ['city', carrier.city],
      ] as const) {
        if (tooLong(value, 60))
          push(
            `.carrier.${key}`,
            'NFE_TRANSPORT_TEXT_TOO_LONG',
            'Up to 60 characters',
          );
        if (value && !isAcceptedText(value))
          push(
            `.carrier.${key}`,
            'TEXT_CHARSET_INVALID',
            'Use only letters, digits and common punctuation (no emoji, line breaks or control characters)',
          );
      }
    }
    if (vehicle) {
      if (!PLATE.test(vehicle.plate))
        push(
          '.vehicle.plate',
          'NFE_VEHICLE_PLATE_INVALID',
          'The plate must have 7 letters and digits (AAA9999 or AAA9A99)',
        );
      if (vehicle.state && !isValidUf(vehicle.state))
        push('.vehicle.state', 'UF_INVALID', 'The vehicle state is not valid');
      if (tooLong(vehicle.rntc, 20))
        push(
          '.vehicle.rntc',
          'NFE_TRANSPORT_TEXT_TOO_LONG',
          'Up to 20 characters',
        );
    }
    (volumes ?? []).forEach((volume, index) => {
      const at = `.volumes[${index}]`;
      if (
        volume.quantity !== null &&
        (!Number.isInteger(volume.quantity) ||
          volume.quantity < 0 ||
          volume.quantity > 999_999_999_999_999)
      )
        push(
          `${at}.quantity`,
          'NFE_VOLUME_QUANTITY_INVALID',
          'The number of volumes is a whole number',
        );
      for (const [key, value] of [
        ['netWeight', volume.netWeight],
        ['grossWeight', volume.grossWeight],
      ] as const)
        if (value !== null && (Number(value) < 0 || Number(value) > MAX_WEIGHT))
          push(
            `${at}.${key}`,
            'NFE_VOLUME_WEIGHT_INVALID',
            'The weight is in kilograms, up to 3 decimals',
          );
      if (
        volume.netWeight !== null &&
        volume.grossWeight !== null &&
        Number(volume.netWeight) > Number(volume.grossWeight)
      )
        push(
          `${at}.netWeight`,
          'NFE_VOLUME_WEIGHT_INVALID',
          'The net weight cannot be greater than the gross weight',
        );
      for (const [key, value] of [
        ['species', volume.species],
        ['brand', volume.brand],
        ['numbering', volume.numbering],
      ] as const) {
        if (tooLong(value, 60))
          push(
            `${at}.${key}`,
            'NFE_TRANSPORT_TEXT_TOO_LONG',
            'Up to 60 characters',
          );
        if (value && !isAcceptedText(value))
          push(
            `${at}.${key}`,
            'TEXT_CHARSET_INVALID',
            'Use only letters, digits and common punctuation (no emoji, line breaks or control characters)',
          );
      }
    });
    return issues;
  },
};
