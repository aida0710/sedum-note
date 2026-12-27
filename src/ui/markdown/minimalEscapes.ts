// Markdown に書き出す文字のエスケープを、要る所だけにする。
//
// Tiptap の書き出しは、「_」「&」「<」などをいつもエスケープする（API_KEY は API\_KEY、R&D は R&amp;D になる）。読み直せば元の文字に
// 戻るが、AI は書かれたとおりの文字として受け取り、パスワードやファイル名を誤って伝えることがある。
// そこで、外しても同じ文字として読み直せるエスケープを外す。読み直して確かめるので、どの字が要るかの決まりを自分では持たない。

// Tiptap（MarkdownManager の encodeTextForMarkdown）がエスケープする字と、その書き方。外しやすいもの（単語の中に出て、Markdown の
// 書式にはなりにくいもの）から並べる。
const ESCAPED_CHARACTERS: ReadonlyArray<{ character: string; escaped: string }> = [
  { character: "&", escaped: "&amp;" },
  { character: "_", escaped: "\\_" },
  { character: ">", escaped: "&gt;" },
  { character: "]", escaped: "\\]" },
  { character: "[", escaped: "\\[" },
  { character: "~", escaped: "\\~" },
  { character: "*", escaped: "\\*" },
  { character: "`", escaped: "\\`" },
  { character: "<", escaped: "&lt;" },
  { character: "\\", escaped: "\\\\" },
];

// 覚えておく結果の数の上限。
const MAX_REMEMBERED_RESULTS = 20_000;

// 同じ文は、書き出すたびに何度も確かめることになるので、結果を覚えておく。
// 本文の文字を持つので、ロックやスペースの切り替えで捨てられるよう、モジュールの変数には置かない。
function remembering<Result>(check: (text: string) => Result): (text: string) => Result {
  const remembered = new Map<string, Result>();
  return (text) => {
    const known = remembered.get(text);
    if (known !== undefined) {
      return known;
    }
    if (remembered.size >= MAX_REMEMBERED_RESULTS) {
      remembered.clear();
    }
    const result = check(text);
    remembered.set(text, result);
    return result;
  };
}

export type EscapeReducer = {
  // 1 つの続いた文字の、要る所だけをエスケープした形。
  escapeText: (text: string) => string;
  // エスケープを省いたブロックの Markdown が、省かないものと同じに読めるか。隣の文字との組み合わせで、読み方が変わることがある。
  isReadAlike: (fewerEscapes: string, allEscapes: string) => boolean;
};

// 読み方。textOf は、1 行を読んだときの文字（段落 1 つの、書式の無い文字にならなければ null）。structureOf は、読んだ文書の形。
export type MarkdownReading = { textOf: (markdown: string) => string | null; structureOf: (markdown: string) => string };

export function createEscapeReducer(reading: MarkdownReading): EscapeReducer {
  const structureOf = remembering(reading.structureOf);
  return {
    escapeText: remembering(createMinimalEscaper(reading.textOf)),
    isReadAlike: (fewerEscapes, allEscapes) => fewerEscapes === allEscapes || structureOf(fewerEscapes) === structureOf(allEscapes),
  };
}

function createMinimalEscaper(textOf: MarkdownReading["textOf"]): EscapeReducer["escapeText"] {
  const isReadBack = (markdown: string, text: string): boolean => {
    // 前後に字があるときと同じ読み方になるよう、字で挟む（行の先頭の「-」や末尾の空白が、箇条書きや改行にならないように）。
    return textOf(`a ${markdown} a`) === `a ${text} a`;
  };
  return (text) => {
    if (!ESCAPED_CHARACTERS.some(({ character }) => text.includes(character)) || isReadBack(text, text)) {
      return text;
    }
    let keptEscapes = ESCAPED_CHARACTERS.filter(({ character }) => text.includes(character));
    for (const candidate of keptEscapes) {
      const fewerEscapes = keptEscapes.filter((kept) => kept !== candidate);
      if (isReadBack(withEscapes(text, fewerEscapes), text)) {
        keptEscapes = fewerEscapes;
      }
    }
    return withEscapes(text, keptEscapes);
  };
}

function withEscapes(text: string, escapes: typeof ESCAPED_CHARACTERS): string {
  const escapedForms = new Map(escapes.map(({ character, escaped }) => [character, escaped]));
  return [...text].map((character) => escapedForms.get(character) ?? character).join("");
}
