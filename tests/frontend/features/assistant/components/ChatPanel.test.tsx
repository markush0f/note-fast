// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatPanel from '../../../../../src/features/assistant/components/ChatPanel';
import { listModels, sendChat } from '../../../../../src/features/assistant/api/ai';

vi.mock('../../../../../src/features/assistant/api/ai', () => ({ listModels: vi.fn(), sendChat: vi.fn() }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listModels).mockResolvedValue(['llama3.2:latest']);
  vi.mocked(sendChat).mockResolvedValue({ message: { role: 'assistant', content: 'Hola, ¿en qué te ayudo?' }, proposal: null });
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Harness() {
  const [open, setOpen] = useState(false);
  return <>
    <button aria-label="Mostrar chat" aria-expanded={open} onClick={() => setOpen(value => !value)}>Asistente</button>
    <ChatPanel open={open} userId="ana" page={{ id: 'page-1', title: 'Mi página', content: 'Contenido', sourceContent: '<p>Contenido</p>' }} onApplyProposal={() => true} onClose={() => setOpen(false)} />
  </>;
}
async function openChat() {
  const toggle = container.querySelector<HTMLButtonElement>('[aria-label="Mostrar chat"]')!;
  await act(async () => { toggle.focus(); toggle.click(); });
  return toggle;
}
function button(label: string) { return container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!; }
function suggest() {
  act(() => [...container.querySelectorAll('button')].find(item => item.textContent === 'Ayúdame a ordenar mis ideas')!.click());
}
async function submit() { await act(async () => button('Enviar mensaje').click()); }

describe('chat lateral con Ollama', () => {
  it('se abre sin remontar el panel y se cierra devolviendo el foco', async () => {
    act(() => root.render(<Harness />));
    expect(listModels).not.toHaveBeenCalled();
    expect(container.querySelector('.chat-slot')!.getAttribute('aria-hidden')).toBe('true');
    const panel = container.querySelector('aside');
    const toggle = await openChat();
    expect(container.querySelector('aside')).toBe(panel);
    expect(container.querySelector('.chat-slot')!.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(container.querySelector('textarea'));
    act(() => button('Ocultar chat').click());
    expect(container.querySelector('aside')).toBe(panel);
    expect(container.querySelector('.chat-slot')!.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(toggle);
  });

  it('conserva el borrador al ocultar el panel con Escape', async () => {
    act(() => root.render(<Harness />));
    await openChat();
    suggest();
    act(() => container.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await openChat();
    expect(container.querySelector('textarea')!.value).toBe('Ayúdame a ordenar mis ideas');
  });

  it('envía mensajes con modelo y cuenta, conserva el historial y permite limpiarlo', async () => {
    act(() => root.render(<Harness />));
    await openChat();
    expect(button('Enviar mensaje').disabled).toBe(true);
    suggest();
    await submit();
    expect(sendChat).toHaveBeenCalledWith('ana', 'llama3.2:latest', [{ role: 'user', content: 'Ayúdame a ordenar mis ideas' }], expect.any(AbortSignal), { id: 'page-1', title: 'Mi página', content: 'Contenido', sourceContent: '<p>Contenido</p>' });
    expect(container.querySelector('[role="log"]')!.textContent).toContain('Hola, ¿en qué te ayudo?');
    act(() => button('Ocultar chat').click());
    await openChat();
    act(() => {
      const input = container.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Continúa');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await submit();
    expect(vi.mocked(sendChat).mock.calls[1][2]).toHaveLength(3);
    act(() => button('Nueva conversación').click());
    expect(container.querySelector('[role="log"]')).toBeNull();
    expect(container.textContent).toContain('Solo se comparte esta página');
  });

  it('abre un chat nuevo al cambiar de proveedor y pide permiso para incluir la página en la nube', async () => {
    vi.mocked(listModels).mockResolvedValue(['llama3.2:latest', 'openai|gpt-4.1-mini']);
    act(() => root.render(<Harness />));
    await openChat();
    suggest();
    await submit();

    const model = container.querySelector<HTMLSelectElement>('#chat-model')!;
    act(() => {
      model.value = 'openai|gpt-4.1-mini';
      model.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(false);
    expect(container.querySelector('[role="log"]')).toBeNull();

    suggest();
    await submit();
    expect(vi.mocked(sendChat).mock.calls[1]).toEqual([
      'ana', 'openai|gpt-4.1-mini', [{ role: 'user', content: 'Ayúdame a ordenar mis ideas' }], expect.any(AbortSignal), undefined,
    ]);
    act(() => checkbox.click());
    act(() => {
      const input = container.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Usa mi nota');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await submit();
    expect(vi.mocked(sendChat).mock.calls[2][4]).toMatchObject({ id: 'page-1', content: 'Contenido' });
  });

  it('muestra propuestas y requiere confirmación antes de aplicarlas', async () => {
    const apply = vi.fn(() => true);
    vi.mocked(sendChat).mockResolvedValueOnce({
      message: { role: 'assistant', content: 'He preparado una propuesta.' },
      proposal: { action: 'append', content: 'Nueva sección\\nCon detalles.', reason: 'Añade el contenido solicitado.' },
    });
    function ProposalHarness() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Abrir</button><ChatPanel open={open} userId="ana" page={{ id: 'page-1', title: 'Mi página', content: 'Contenido', sourceContent: '<p>Contenido</p>' }} onApplyProposal={apply} onClose={() => setOpen(false)} /></>;
    }
    act(() => root.render(<ProposalHarness />));
    await act(async () => container.querySelector('button')!.click());
    suggest();
    await submit();
    expect(container.textContent).toContain('Nueva sección');
    expect(apply).not.toHaveBeenCalled();
    await act(async () => [...container.querySelectorAll('button')].find(item => item.textContent === 'Aplicar propuesta')!.click());
    expect(apply).toHaveBeenCalledWith({ action: 'append', content: 'Nueva sección\\nCon detalles.', reason: 'Añade el contenido solicitado.' }, { id: 'page-1', title: 'Mi página', content: 'Contenido', sourceContent: '<p>Contenido</p>' });
    expect(container.textContent).toContain('Propuesta aplicada y guardada.');
  });

  it('muestra errores y restaura el mensaje para reintentarlo sin duplicarlo', async () => {
    vi.mocked(sendChat).mockRejectedValueOnce(new Error('Ollama no está disponible'));
    act(() => root.render(<Harness />));
    await openChat();
    suggest();
    await submit();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain('Ollama no está disponible');
    expect(container.querySelector('textarea')!.value).toBe('Ayúdame a ordenar mis ideas');
    await submit();
    expect(vi.mocked(sendChat).mock.calls[1][2]).toHaveLength(1);
  });

  it('gestiona la lista vacía, el error de conexión y la actualización', async () => {
    vi.mocked(listModels).mockRejectedValueOnce(new Error('No se puede conectar con Ollama'));
    act(() => root.render(<Harness />));
    await openChat();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain('No se puede conectar');
    vi.mocked(listModels).mockResolvedValueOnce([]);
    await act(async () => button('Actualizar modelos').click());
    expect(container.textContent).toContain('ollama pull llama3.2');
    suggest();
    expect(button('Enviar mensaje').disabled).toBe(true);
    await act(async () => button('Actualizar modelos').click());
    expect(button('Enviar mensaje').disabled).toBe(false);
  });

  it('detiene la petición y restaura el borrador', async () => {
    vi.mocked(sendChat).mockImplementation((_user, _model, _messages, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    act(() => root.render(<Harness />));
    await openChat();
    suggest();
    await submit();
    expect(container.querySelector('[role="status"]')!.textContent).toContain('Generando');
    await act(async () => [...container.querySelectorAll('button')].find(item => item.textContent === 'Detener')!.click());
    expect(vi.mocked(sendChat).mock.calls[0][3].aborted).toBe(true);
    expect(container.querySelector('textarea')!.value).toBe('Ayúdame a ordenar mis ideas');
    expect(container.textContent).toContain('Respuesta detenida');
  });
});
