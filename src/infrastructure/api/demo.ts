import { blockHTML, type ChartBlockData } from '../../features/editor/blocks/note-blocks';
import type { Workspace } from '../../features/workspace/model/workspace';
import { dbGet, dbPut } from '../storage/offline-db';

const user = { id: 'iranotes-demo', name: 'Cuenta de demostración', email: 'demo@example.invalid' };
const date = '2026-03-02T10:00:00Z';

function seedWorkspace(): Workspace {
  const attendance: ChartBlockData = {
    version: 1, title: 'Asistencia por sesión', type: 'bar',
    series: [{ name: 'Asistentes', color: '#7656b4' }],
    rows: [{ label: 'Enero', values: [12] }, { label: 'Febrero', values: [18] }, { label: 'Marzo', values: [24] }],
  };
  return {
    version: 4,
    notebooks: [
      { id: 'demo-workshop', name: 'Taller de fotografía', description: 'Planificación y seguimiento de un taller ficticio.' },
      { id: 'demo-personal', name: 'Notas personales', description: 'Ideas y listas de ejemplo.' },
    ],
    notes: [
      { id: 'demo-plan', notebookId: 'demo-workshop', title: 'Plan de la próxima sesión', favorite: true, createdAt: date, updatedAt: date,
        content: '<h2>Fotografía urbana</h2><p>El objetivo es practicar el encuadre y observar cómo cambia la luz a lo largo de la tarde.</p><h3>Preparación</h3><ul><li>Elegir un punto de encuentro.</li><li>Preparar tres ejercicios de composición.</li><li>Reservar tiempo para revisar las fotos en grupo.</li></ul>' },
      { id: 'demo-attendance', notebookId: 'demo-workshop', title: 'Seguimiento de asistencia', favorite: false, createdAt: date, updatedAt: date,
        content: '<p>Datos ficticios de las tres primeras sesiones del taller.</p>' + blockHTML('chart', attendance, 'demo-attendance-chart') },
      { id: 'demo-ideas', notebookId: 'demo-personal', title: 'Ideas para el fin de semana', favorite: true, createdAt: date, updatedAt: date,
        content: '<h2>Planes</h2><ul><li>Pasear por el parque y llevar la cámara.</li><li>Visitar la biblioteca.</li><li>Revisar el álbum del taller.</li></ul>' },
    ],
  };
}

interface DemoWorkspace { workspace: Workspace; revision: number }
const workspaceKey = 'demo-server-workspace';

export async function demoFetch(path: string, init?: RequestInit): Promise<Response> {
  init?.signal?.throwIfAborted();
  const method = init?.method ?? 'GET';
  if (path === '/api/me') return Response.json({ user });
  if (path === '/api/sync') {
    const current = await dbGet<DemoWorkspace>('state', workspaceKey) ?? { workspace: seedWorkspace(), revision: 1 };
    if (method === 'GET') return Response.json(current);
    if (method === 'PUT') {
      if (new Headers(init?.headers).get('If-Match') !== String(current.revision)) return Response.json({ error: 'conflict' }, { status: 409 });
      const revision = current.revision + 1;
      await dbPut('state', workspaceKey, { workspace: JSON.parse(String(init?.body)) as Workspace, revision });
      return Response.json({ revision });
    }
  }
  if (path === '/api/files/reconcile') return Response.json({ available: [] });
  if (path.startsWith('/api/files/') && method === 'PUT') return new Response(null, { status: 204 });
  if (path === '/api/ai/models') return Response.json({ models: ['demo|example'], labels: { 'demo|example': 'Asistente simulado' } });
  if (path === '/api/ai/chat' && method === 'POST') {
    const input = JSON.parse(String(init?.body)) as { page?: unknown };
    return Response.json({
      message: { role: 'assistant', content: input.page
        ? 'He preparado una propuesta de ejemplo. Puedes revisarla y aplicarla desde el panel.'
        : 'Esta es una respuesta simulada. Abre una página e inclúyela en el chat para probar una propuesta de edición.' },
      proposal: input.page ? { action: 'append', reason: 'Propuesta simulada', content: 'Próximos pasos\n1. Revisar la nota.\n2. Acordar la próxima tarea.' } : null,
    });
  }
  return Response.json({ error: 'not_found' }, { status: 404 });
}
