import { consultarGuibis, guibisActivo } from './sources/guibis';
import { sriLookup } from './sources/sri';

export interface NombreResuelto {
  nombre: string;
  fuente: 'busqueda' | 'sri' | 'guibis' | '';
}

/**
 * Nombre de la persona/empresa a partir de lo buscado:
 * el nombre escrito, el del SRI (si la cédula/RUC tiene RUC) o, si no, el que devuelve Guibis
 * (solo cédulas que tienen causas en la Función Judicial).
 * La consulta a Guibis es la misma que usa la tarjeta de antecedentes (caché compartida: un solo cobro).
 */
export async function resolverNombre(q: { kind: string; value: string }): Promise<NombreResuelto> {
  if (q.kind === 'nombre') return { nombre: q.value, fuente: 'busqueda' };

  const sri = (await sriLookup(q.value).catch(() => null))?.razonSocial;
  if (sri) return { nombre: sri, fuente: 'sri' };

  if (q.kind === 'cedula' && guibisActivo()) {
    const r = await consultarGuibis(q.value).catch(() => null);
    const g = r?.data.find((j) => j.nombre?.trim())?.nombre?.trim();
    if (g) return { nombre: g, fuente: 'guibis' };
  }
  return { nombre: '', fuente: '' };
}

export const nombrePorId = async (q: { kind: string; value: string }) => (await resolverNombre(q)).nombre;
