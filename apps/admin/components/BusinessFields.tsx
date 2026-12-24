import { STATES, cnpj, phone, postalCode } from '@/lib/format';

/** MORG-001/003: registration data of the company or of one store; every field is optional. */
export function BusinessFields({ id, d }: { id: string; d: Record<string, string | null> }) {
  const field = (name: string, label: string, value: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={`${id}-${name}`}>{label}</label><input id={`${id}-${name}`} name={name} defaultValue={value} {...more} /></div>
  );
  return (
    <>
      {field('legalName', 'Razão social', d.legalName ?? '', { minLength: 2, maxLength: 150 })}
      {field('taxId', 'CNPJ', cnpj(d.taxId), { maxLength: 18, placeholder: '00.000.000/0000-00', autoComplete: 'off' })}
      {field('phone', 'Telefone com DDD', phone(d.phone), { type: 'tel', maxLength: 20 })}
      {field('email', 'E-mail de contato', d.email ?? '', { type: 'email', maxLength: 254 })}
      {field('postalCode', 'CEP', postalCode(d.postalCode), { inputMode: 'numeric', maxLength: 9 })}
      {field('street', 'Rua', d.street ?? '', { maxLength: 120 })}
      {field('number', 'Número', d.number ?? '', { maxLength: 20 })}
      {field('complement', 'Complemento', d.complement ?? '', { maxLength: 60 })}
      {field('district', 'Bairro', d.district ?? '', { maxLength: 80 })}
      {field('city', 'Cidade', d.city ?? '', { maxLength: 80 })}
      <div className="field"><label htmlFor={`${id}-state`}>UF</label>
        <select key={d.state ?? ''} id={`${id}-state`} name="state" defaultValue={d.state ?? ''}>
          <option value="">—</option>
          {STATES.map(s => <option key={s}>{s}</option>)}
        </select></div>
    </>
  );
}
