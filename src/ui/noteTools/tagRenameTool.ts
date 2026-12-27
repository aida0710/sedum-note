// タグの名前を、使っている全部のメモで変えるツール。もうあるタグの名前にすると、2 つのタグが 1 つになる。

import type { JSONContent } from "@tiptap/core";
import { FOOTNOTE_NODE, hashtagPatternOf, isTagName } from "../../core/notes/bodyText";
import { summarizeNote } from "../../core/notes/noteQueries";
import type { BulkTextReplacer } from "./bulkTextReplacement";
import { UNDO_HINT } from "./bulkUndoTools";
import { DRY_RUN_SCHEMA } from "./noteBodyEdit";
import { type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { objectSchema, optionalBoolean, requiredString } from "./toolArguments";
import { type ReplacedDocument, replacePatternInDocument } from "./textReplacement";

const tagArgument = (toolArguments: ToolArguments, name: string): string => {
  const tag = requiredString(toolArguments, name).replace(/^#/, "");
  if (!isTagName(tag)) {
    throw new NoteToolError(`${name} must be a tag: letters, digits, _, - and / only, without spaces`);
  }
  return tag;
};

// 脚注の文は、本文の文字ではなく脚注の印の属性に入っているので、本文の置換とは別に置き換える。
function withFootnotesReplaced(node: JSONContent, pattern: RegExp, newText: string): ReplacedDocument {
  const children = (node.content ?? []).map((child) => withFootnotesReplaced(child, pattern, newText));
  const text = node.type === FOOTNOTE_NODE ? String(node.attrs?.text ?? "") : "";
  const ownCount = [...text.matchAll(pattern)].length;
  return {
    document: {
      ...node,
      ...(node.content ? { content: children.map(({ document }) => document) } : {}),
      ...(ownCount > 0 ? { attrs: { ...node.attrs, text: text.replace(pattern, () => newText) } } : {}),
    },
    replacementCount: children.reduce((total, { replacementCount }) => total + replacementCount, ownCount),
  };
}

function renameTagInDocument(document: JSONContent, tag: string, newTag: string): ReplacedDocument {
  const pattern = hashtagPatternOf(tag);
  const inText = replacePatternInDocument(document, { pattern, newText: `#${newTag}` });
  const inFootnotes = withFootnotesReplaced(inText.document, new RegExp(pattern, "gu"), `#${newTag}`);
  return { document: inFootnotes.document, replacementCount: inText.replacementCount + inFootnotes.replacementCount };
}

export function tagRenameTool({ repository }: NoteToolContext, replaceTextInBulk: BulkTextReplacer): NoteTool {
  return {
    name: "rename_tag",
    title: "Rename or merge a tag",
    description: `Renames a tag in every note that uses it, except those in the trash. When newTag is already in use, the two tags become one. Tags are told apart as list_tags shows them, upper and lower case included. ${UNDO_HINT}`,
    category: "edit",
    destructiveHint: true,
    inputSchema: objectSchema({
      tag: { type: "string", description: "The tag to rename, with or without the #" },
      newTag: { type: "string", description: "The new name, with or without the #" },
      dryRun: DRY_RUN_SCHEMA,
    }, ["tag", "newTag"]),
    prepare: async (toolArguments) => {
      const [tag, newTag] = [tagArgument(toolArguments, "tag"), tagArgument(toolArguments, "newTag")];
      const notes = repository.notes().filter((note) => note.content.trashedAt === null && summarizeNote(note).tags.includes(tag));
      if (notes.length === 0) {
        throw new NoteToolError(`no note has the tag #${tag}; list_tags shows the tags in use`);
      }
      const staleSearches = repository.savedSearches().filter(({ content }) => content.tag === tag);
      const dryRun = optionalBoolean(toolArguments, "dryRun") ?? false;
      return replaceTextInBulk({
        toolName: "rename_tag",
        notes,
        replaceIn: (document) => renameTagInDocument(document, tag, newTag),
        dryRun,
        preview: (described) => ({ kind: dryRun ? "checkTagRename" : "renameTag", tag, newTag, ...described }),
        warnings: staleSearches.map(({ id, content }) => `the saved search ${JSON.stringify(content.name)} (${id}) still looks for #${tag}`),
      });
    },
  };
}
