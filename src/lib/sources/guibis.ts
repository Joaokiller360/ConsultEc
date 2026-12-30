import { cached, fetchT } from '../http';
import type { Table } from '../types';

/**
 * Antecedentes (causas penales en la Función Judicial) vía la API de Guibis.
 * Se activa con GUIBIS_KEY. Cada respuesta 200 se cobra (también «sin antecedentes»),
 * por eso los resultados se guardan en caché.
 */
const URL_API = process.env.GUIBIS_API_URL || 'https://guibis.com/dev/antecedentes';
const key = () => process.env.GUIBIS_KEY || import.meta.env?.GUIBIS_KEY || '';
const TTL = 6 * 60 * 60_000;

export const guibisActivo = () => !!key();

export interface Juicio {
  idJuicio?: string;
  nombre?: string;
  nombreDelito?: string;
  nombreMateria?: string;
  nombreJudicatura?: string;
  fechaProvidencia?: string;
  nombreProvincia?: string;
}

export interface GuibisResult {
  cedula: string;
  total: number;
  juicios: number;
  data: Juicio[];
}

/** Errores sin cobro o de servicio: la tarjeta pasa a modo manual (portal oficial). */
export class GuibisNoDisponible extends Error {}

const MENSAJES: Record<number, string> = {
  401: 'La KEY de Guibis no corresponde a ningún usuario (revisa GUIBIS_KEY).',
  402: 'El servicio de Guibis no tiene saldo disponible en este momento.',
  422: 'La Función Judicial no respondió a través de Guibis (o la cédula no es válida).',
  429: 'Se agotó el cupo por minuto del servicio de Guibis.',
};

export function consultarGuibis(cedula: string): Promise<GuibisResult> {
  return cached(`guibis:${cedula}`, TTL, async () => {
    const res = await fetchT(
      URL_API,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ KEY: key(), cedula }),
      },
      25_000,
    );
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;

    if (res.status === 401) throw new Error(MENSAJES[401]);
    if (res.status in MENSAJES) throw new GuibisNoDisponible(MENSAJES[res.status]);
    if (!res.ok) throw new GuibisNoDisponible(`Guibis respondió ${res.status}.`);
    if (!body || body.status !== 'success') {
      throw new GuibisNoDisponible(String(body?.message || 'Respuesta inesperada de Guibis.'));
    }

    const data = Array.isArray(body.data) ? (body.data as Juicio[]) : [];
    return {
      cedula: String(body.cedula ?? cedula),
      total: Number(body.total) || data.length,
      juicios: Number(body.juicios) || 0,
      data,
    };
  });
}

/** "dd/mm/aaaa" → número comparable (aaaammdd). */
const ordenFecha = (s?: string) => {
  const m = s?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : 0;
};

/** Una fila por juicio (la providencia más reciente), ordenadas de la más nueva a la más antigua. */
export function agruparJuicios(data: Juicio[]): Juicio[] {
  const porId = new Map<string, Juicio>();
  for (const j of data) {
    const id = j.idJuicio || `${j.nombreJudicatura}|${j.nombreDelito}|${j.fechaProvidencia}`;
    const prev = porId.get(id);
    if (!prev || ordenFecha(j.fechaProvidencia) > ordenFecha(prev.fechaProvidencia)) porId.set(id, j);
  }
  return [...porId.values()].sort((a, b) => ordenFecha(b.fechaProvidencia) - ordenFecha(a.fechaProvidencia));
}

export function tablaJuicios(juicios: Juicio[]): Table {
  return {
    title: 'Causas penales',
    columns: ['N.º de causa', 'Delito', 'Materia', 'Judicatura', 'Provincia', 'Última providencia'],
    rows: juicios.map((j) => [
      j.idJuicio
        ? {
            text: j.idJuicio,
            href: `https://procesosjudiciales.funcionjudicial.gob.ec/expel-busqueda-avanzada?numeroCausa=${encodeURIComponent(j.idJuicio)}`,
          }
        : '—',
      j.nombreDelito || '—',
      j.nombreMateria || '—',
      j.nombreJudicatura || '—',
      j.nombreProvincia || '—',
      j.fechaProvidencia || '—',
    ]),
  };
}
