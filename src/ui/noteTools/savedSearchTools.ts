// 保存した検索（左の列に並ぶ、名前を付けた検索）を一覧にする・作る・削除するツール。

import type { LiveSavedSearch } from "../../core/notes/noteRecords";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { ID_SCHEMA, objectSchema, optionalString, requiredString } from "./toolArguments";

const describeSavedSearch = ({ id, content }: LiveSavedSearch) => ({ savedSearchId: id, name: content.name, query: content.searchText, notebookId: content.notebookId, tag: content.tag });

export function savedSearchTools({ repository, notebookIdArgument }: NoteToolContext): NoteTool[] {
  return [
    {
      name: "list_saved_searches",
      title: "List saved searches",
      description: "Lists the searches the user saved. To run one, pass its query, notebookId and tag to search_notes.",
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({}),
      prepare: async () => ({
        preview: { kind: "listSavedSearches" },
        isCurrent: ALWAYS_CURRENT,
        run: async () => ({ savedSearches: repository.savedSearches().map(describeSavedSearch) }),
      }),
    },
    {
      name: "create_saved_search",
      title: "Save a search",
      description: "Saves a search, which the user opens from the sidebar.",
      category: "edit",
      destructiveHint: false,
      inputSchema: objectSchema({
        name: { type: "string" },
        query: { type: "string", description: "The words to search for, written as in search_notes" },
        notebookId: { ...ID_SCHEMA, description: "Search only this notebook" },
        tag: { type: "string", description: "Search only notes with this tag, instead of a notebook" },
      }, ["name"]),
      prepare: async (toolArguments) => {
        const name = requiredString(toolArguments, "name");
        const searchText = optionalString(toolArguments, "query") ?? "";
        const notebookId = notebookIdArgument(toolArguments) ?? null;
        const tag = optionalString(toolArguments, "tag")?.replace(/^#/, "") ?? null;
        if (notebookId !== null && tag !== null) {
          throw new NoteToolError("pass either notebookId or tag; the other can go in query as #tag or notebook:name");
        }
        if (searchText.trim() === "" && notebookId === null && tag === null) {
          throw new NoteToolError("pass a query, a notebookId or a tag to search for");
        }
        return {
          preview: { kind: "createSavedSearch", name },
          isCurrent: ALWAYS_CURRENT,
          run: async () => describeSavedSearch(await repository.createSavedSearch({ name, searchText, notebookId, tag })),
        };
      },
    },
    {
      name: "delete_saved_search",
      title: "Delete a saved search",
      description: "Deletes a saved search. The notes it finds are not touched.",
      category: "edit",
      destructiveHint: true,
      inputSchema: objectSchema({ savedSearchId: ID_SCHEMA }, ["savedSearchId"]),
      prepare: async (toolArguments) => {
        const savedSearch = repository.savedSearches().find(({ id }) => id === toolArguments.savedSearchId);
        if (!savedSearch) {
          throw new NoteToolError("there is no saved search with that id");
        }
        return {
          preview: { kind: "deleteSavedSearch", name: savedSearch.content.name },
          isCurrent: ALWAYS_CURRENT,
          run: async () => {
            await repository.removeSavedSearch(savedSearch.id);
            return { deletedSavedSearchId: savedSearch.id };
          },
        };
      },
    },
  ];
}
