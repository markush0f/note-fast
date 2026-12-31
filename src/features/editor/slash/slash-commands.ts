export interface SlashQuery {
  query: string;
  length: number;
}

export type SlashCommandId =
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "blockquote"
  | "codeBlock"
  | "horizontalRule"
  | "table"
  | "chart"
  | "spreadsheet"
  | "attachment"
  | "noteLink"
  | "date";

export type SlashCommandGroup = "Texto" | "Insertar";

export interface SlashCommandItem {
  id: SlashCommandId;
  group: SlashCommandGroup;
  label: string;
  description: string;
  keywords: string;
  hint?: string;
}

export const SLASH_COMMANDS: readonly SlashCommandItem[] = [
  {
    id: "heading1",
    group: "Texto",
    label: "Título 1",
    description: "Encabezado principal",
    keywords: "h1 titulo encabezado grande seccion",
    hint: "#",
  },
  {
    id: "heading2",
    group: "Texto",
    label: "Título 2",
    description: "Encabezado de sección",
    keywords: "h2 subtitulo encabezado seccion",
    hint: "##",
  },
  {
    id: "heading3",
    group: "Texto",
    label: "Título 3",
    description: "Encabezado pequeño",
    keywords: "h3 subtitulo encabezado pequeno",
    hint: "###",
  },
  {
    id: "bulletList",
    group: "Texto",
    label: "Lista con viñetas",
    description: "Lista simple de puntos",
    keywords: "lista vinetas puntos bullets ul",
    hint: "-",
  },
  {
    id: "orderedList",
    group: "Texto",
    label: "Lista numerada",
    description: "Lista ordenada con números",
    keywords: "lista numerada numeros pasos ol",
    hint: "1.",
  },
  {
    id: "taskList",
    group: "Texto",
    label: "Lista de tareas",
    description: "Casillas para marcar pendientes",
    keywords: "tareas checklist todo check pendiente casilla",
    hint: "[]",
  },
  {
    id: "blockquote",
    group: "Texto",
    label: "Cita",
    description: "Destaca una frase o apunte",
    keywords: "cita quote bloque nota",
    hint: ">",
  },
  {
    id: "codeBlock",
    group: "Texto",
    label: "Bloque de código",
    description: "Fragmento en fuente monoespaciada",
    keywords: "codigo code snippet pre programacion",
    hint: "```",
  },
  {
    id: "horizontalRule",
    group: "Texto",
    label: "Separador",
    description: "Línea divisoria horizontal",
    keywords: "linea separador divisor hr regla",
    hint: "---",
  },
  {
    id: "table",
    group: "Insertar",
    label: "Tabla",
    description: "Tabla rápida de filas y columnas",
    keywords: "tabla table filas columnas cuadricula grid",
  },
  {
    id: "chart",
    group: "Insertar",
    label: "Gráfica",
    description: "Gráfica de barras o líneas",
    keywords: "grafica grafico chart barras lineas datos",
  },
  {
    id: "spreadsheet",
    group: "Insertar",
    label: "Hoja de cálculo",
    description: "Tabla interactiva con fórmulas",
    keywords: "hoja calculo excel tabla spreadsheet formulas celdas",
  },
  {
    id: "attachment",
    group: "Insertar",
    label: "Imagen o PDF",
    description: "Adjunta una imagen o documento",
    keywords: "imagen foto pdf archivo adjunto subir documento",
  },
  {
    id: "noteLink",
    group: "Insertar",
    label: "Enlace a página",
    description: "Vincula otra página de tu cuaderno",
    keywords: "enlace link pagina nota referencia wiki",
    hint: "[[",
  },
  {
    id: "date",
    group: "Insertar",
    label: "Fecha de hoy",
    description: "Inserta la fecha actual",
    keywords: "fecha hoy dia calendario date",
  },
];

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");

/**
 * Matches a `/` command trigger at the start of a block or right after whitespace.
 * Ignores URLs (`https://...`), dates (`12/05`), paths (`a/b`), or a bare `/ ` followed by space.
 */
export function findSlashQuery(textBefore: string): SlashQuery | null {
  const start = textBefore.lastIndexOf("/");
  if (start < 0) return null;
  if (start > 0 && !/\s/u.test(textBefore[start - 1])) return null;
  const query = textBefore.slice(start + 1);
  if (query.length > 40) return null;
  if (/^\s/u.test(query) || query.includes("/")) return null;
  return { query, length: textBefore.length - start };
}

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const search = normalize(query.trim());
  if (!search) return [...SLASH_COMMANDS];
  const tokens = search.split(/\s+/u).filter(Boolean);

  return SLASH_COMMANDS.map((item, index) => {
    const label = normalize(item.label);
    const haystack = normalize(`${item.label} ${item.description} ${item.keywords}`);
    if (!tokens.every((token) => haystack.includes(token))) return null;
    const score = label.startsWith(search)
      ? 0
      : label.includes(search)
        ? 1
        : normalize(item.keywords).split(" ").some((k) => k.startsWith(search))
          ? 2
          : 3;
    return { item, score, index };
  })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}
