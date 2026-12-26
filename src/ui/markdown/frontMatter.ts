// Markdown のファイルの先頭に書く、メモの項目（タイトルなど）とプロパティ。「---」で挟んだ「名前: 値」の行にする。
// 値は JSON の形で書く（YAML としても読める）。読むときは、この形の行だけを拾う。

export type NoteFrontMatter = {
  title?: string;
  created?: string;
  updated?: string;
  // メモの ID。取り込むときに、本文のリンクが指す ID を、作り直したメモの ID に読み替えるのに使う。
  noteId?: string;
  // メモのプロパティ。名前から値。読んだときの値は、書いてあった文字のまま（種類に合わせるのは呼び出し側）。
  properties?: Record<string, string | number | boolean>;
};

// 項目ごとの、ファイルに書く名前。メモの ID は、ほかのアプリや利用者のプロパティが使う「id」と重ならない名前にする。
const WRITTEN_NAMES = { title: "title", created: "created", updated: "updated", noteId: "sedum-note-id" } as const;
type FrontMatterField = keyof typeof WRITTEN_NAMES;
const FRONT_MATTER_FIELDS = Object.keys(WRITTEN_NAMES) as FrontMatterField[];
const FRONT_MATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function withFrontMatter(frontMatter: NoteFrontMatter, markdown: string): string {
  const lines = FRONT_MATTER_FIELDS
    .filter((field) => frontMatter[field] !== undefined)
    .map((field) => `${WRITTEN_NAMES[field]}: ${JSON.stringify(frontMatter[field])}`);
  // 決まった項目と同じ名前や、行を壊す名前（「:」や改行を含む）のプロパティは書かない。
  const propertyLines = Object.entries(frontMatter.properties ?? {})
    .filter(([name]) => !isReservedName(name) && !/[:\r\n]/.test(name) && name.trim() !== "")
    .map(([name, value]) => `${name}: ${JSON.stringify(value)}`);
  return `---\n${[...lines, ...propertyLines].join("\n")}\n---\n\n${markdown}`;
}

export function splitFrontMatter(text: string): { frontMatter: NoteFrontMatter; markdown: string } {
  const match = FRONT_MATTER_PATTERN.exec(text);
  if (!match) {
    return { frontMatter: {}, markdown: text };
  }
  const frontMatter: NoteFrontMatter = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const separator = line.indexOf(":");
    const writtenName = line.slice(0, separator).trim();
    const field = FRONT_MATTER_FIELDS.find((candidate) => WRITTEN_NAMES[candidate] === writtenName);
    if (separator > 0 && field) {
      frontMatter[field] = unquoted(line.slice(separator + 1).trim());
    } else if (separator > 0 && writtenName !== "") {
      frontMatter.properties = { ...frontMatter.properties, [writtenName]: unquoted(line.slice(separator + 1).trim()) };
    }
  }
  return { frontMatter, markdown: text.slice(match[0].length) };
}

function isReservedName(name: string): boolean {
  return (Object.values(WRITTEN_NAMES) as string[]).includes(name);
}

function unquoted(value: string): string {
  if (value.startsWith('"')) {
    try {
      return String(JSON.parse(value));
    } catch {
      return value;
    }
  }
  return value.replace(/^'(.*)'$/, "$1");
}
