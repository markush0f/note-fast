export const EDITOR_SPACINGS = [
  { id: 'compact', label: 'Compacto' },
  { id: 'normal', label: 'Normal' },
  { id: 'wide', label: 'Amplio' },
] as const;

export type EditorSpacing = (typeof EDITOR_SPACINGS)[number]['id'];
export const DEFAULT_EDITOR_SPACING: EditorSpacing = 'normal';

export function isEditorSpacing(value: unknown): value is EditorSpacing {
  return EDITOR_SPACINGS.some(({ id }) => id === value);
}
