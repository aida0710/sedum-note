// ノートブックを作る・変える・削除するツールと、ノートブックが持つプロパティの定義を変えるツール。

import { DATABASE_LAYOUTS, type DatabaseView, TITLE_COLUMN, UPDATED_COLUMN } from "../../core/notes/databaseView";
import { isNotebookWithin } from "../../core/notes/noteQueries";
import { PROPERTY_TYPES, type PropertyDefinition, type PropertyType } from "../../core/notes/noteProperties";
import type { LiveNotebook, NotebookContent } from "../../core/notes/noteRecords";
import { NOTEBOOK_COLOR_CHOICES, NOTEBOOK_ICON_CHOICES } from "../shared/notebookAppearance";
import { propertyNamed } from "./noteFieldArguments";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { ID_SCHEMA, NULLABLE_ID_SCHEMA, objectSchema, optionalString, requiredString } from "./toolArguments";

const SORT_DIRECTIONS = ["ascending", "descending"] as const;

// 承認のカードに出す、変える項目と前後の値。色・アイコン・レイアウトは、記録に書く名前のまま。値が無ければ空の文字にする。
export type ShownNotebookChange = { field: "name" | "parent" | "color" | "icon" | "view"; before: string; after: string };

export function notebookTools(context: NoteToolContext): NoteTool[] {
  const { repository, notebookOf, describeNotebook } = context;
  const describeAfterChange = (notebook: LiveNotebook) => describeNotebook(repository.notebooks().find(({ id }) => id === notebook.id) ?? notebook);

  const viewArgument = (toolArguments: ToolArguments, { databaseView, properties }: NotebookContent): DatabaseView | undefined => {
    const given = toolArguments.view as (Partial<Record<keyof DatabaseView, string>>) | undefined;
    if (given === undefined) {
      return undefined;
    }
    const isFixedColumn = given.sortBy === TITLE_COLUMN || given.sortBy === UPDATED_COLUMN;
    const groupBy = given.groupBy === undefined ? null : propertyNamed(properties, given.groupBy);
    if (groupBy !== null && groupBy.type !== "select") {
      throw new NoteToolError("a board can only be grouped by a select property");
    }
    return {
      ...databaseView,
      ...(given as Pick<DatabaseView, "layout" | "sortDirection">),
      sortBy: given.sortBy === undefined ? databaseView.sortBy : isFixedColumn ? given.sortBy! : propertyNamed(properties, given.sortBy).id,
      groupBy: groupBy?.id ?? databaseView.groupBy,
    };
  };

  const parentArgument = (toolArguments: ToolArguments, notebook: LiveNotebook): string | null | undefined => {
    if (toolArguments.parentNotebookId === undefined || toolArguments.parentNotebookId === null) {
      return toolArguments.parentNotebookId as null | undefined;
    }
    const parent = notebookOf(toolArguments, "parentNotebookId");
    if (isNotebookWithin(repository.notebooks(), parent.id, notebook.id)) {
      throw new NoteToolError("a notebook cannot be moved into itself or into a notebook inside it");
    }
    return parent.id;
  };

  const notebookEditOf = (toolArguments: ToolArguments, notebook: LiveNotebook) => {
    const { content } = notebook;
    const nameOf = (notebookId: string | null) => repository.notebooks().find(({ id }) => id === notebookId)?.content.name ?? "";
    const changes: Partial<NotebookContent> = {};
    const shown: ShownNotebookChange[] = [];
    const name = optionalString(toolArguments, "name");
    if (name !== undefined) {
      changes.name = name;
      shown.push({ field: "name", before: content.name, after: name });
    }
    const parentId = parentArgument(toolArguments, notebook);
    if (parentId !== undefined) {
      changes.parentId = parentId;
      shown.push({ field: "parent", before: nameOf(content.parentId), after: nameOf(parentId) });
    }
    const [colorName, iconName] = [toolArguments.color, toolArguments.icon] as Array<string | null | undefined>;
    if (colorName !== undefined) {
      changes.colorName = colorName;
      shown.push({ field: "color", before: content.colorName ?? "", after: colorName ?? "" });
    }
    if (iconName !== undefined) {
      changes.iconName = iconName;
      shown.push({ field: "icon", before: content.iconName ?? "", after: iconName ?? "" });
    }
    const databaseView = viewArgument(toolArguments, content);
    if (databaseView !== undefined) {
      changes.databaseView = databaseView;
      shown.push({ field: "view", before: content.databaseView.layout, after: databaseView.layout });
    }
    return { changes, shown };
  };

  const createNotebook: NoteTool = {
    name: "create_notebook",
    title: "Create a notebook",
    description: "Creates a notebook, optionally inside another notebook.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({ name: { type: "string" }, parentNotebookId: { ...NULLABLE_ID_SCHEMA, description: "The notebook to create it in. Omit it or pass null to create it at the top level" } }, ["name"]),
    prepare: async (toolArguments) => {
      const name = requiredString(toolArguments, "name");
      const parent = (toolArguments.parentNotebookId ?? null) === null ? null : notebookOf(toolArguments, "parentNotebookId");
      return {
        preview: { kind: "createNotebook", name, parentName: parent?.content.name ?? null },
        isCurrent: ALWAYS_CURRENT,
        run: async () => describeNotebook(await repository.createNotebook(name, parent?.id ?? null)),
      };
    },
  };

  const updateNotebook: NoteTool = {
    name: "update_notebook",
    title: "Rename, move or restyle a notebook",
    description: "Changes the fields that are given and leaves the others as they are. Moving a notebook takes its notes and the notebooks inside it along.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({
      notebookId: ID_SCHEMA,
      name: { type: "string" },
      parentNotebookId: { ...NULLABLE_ID_SCHEMA, description: "The notebook to move it into, or null for the top level" },
      color: { type: ["string", "null"], enum: [...Object.keys(NOTEBOOK_COLOR_CHOICES), null], description: "null lets the app choose" },
      icon: { type: ["string", "null"], enum: [...Object.keys(NOTEBOOK_ICON_CHOICES), null], description: "null shows a colored dot" },
      view: {
        ...objectSchema({
          layout: { type: "string", enum: DATABASE_LAYOUTS },
          sortBy: { type: "string", description: `${TITLE_COLUMN}, ${UPDATED_COLUMN}, or the name or id of a property` },
          sortDirection: { type: "string", enum: SORT_DIRECTIONS },
          groupBy: { type: "string", description: "The name or id of the select property that makes the columns of a board" },
        }),
        description: "How the notebook looks when the user opens it as a database",
      },
    }, ["notebookId"]),
    prepare: async (toolArguments) => {
      const notebook = notebookOf(toolArguments);
      const { changes, shown } = notebookEditOf(toolArguments, notebook);
      const isRenameOnly = shown.length === 1 && changes.name !== undefined;
      return {
        preview: isRenameOnly
          ? { kind: "renameNotebook", notebookId: notebook.id, before: notebook.content.name, after: changes.name! }
          : { kind: "updateNotebook", notebookId: notebook.id, name: notebook.content.name, changes: shown },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          await repository.updateNotebook(notebook.id, changes);
          await repository.flush();
          return describeAfterChange(notebook);
        },
      };
    },
  };

  const deleteNotebook: NoteTool = {
    name: "delete_notebook",
    title: "Delete a notebook",
    description: "Deletes a notebook. Its notes and the notebooks inside it are not deleted; they move up one level (notes in a top-level notebook end up outside every notebook).",
    category: "trash",
    destructiveHint: true,
    inputSchema: objectSchema({ notebookId: ID_SCHEMA }, ["notebookId"]),
    prepare: async (toolArguments) => {
      const notebook = notebookOf(toolArguments);
      const noteCount = repository.notes().filter((note) => note.content.notebookId === notebook.id).length;
      const childCount = repository.notebooks().filter((candidate) => candidate.content.parentId === notebook.id).length;
      return {
        preview: { kind: "deleteNotebook", notebookId: notebook.id, name: notebook.content.name, noteCount, childCount },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          await repository.removeNotebook(notebook.id);
          return { deletedNotebookId: notebook.id };
        },
      };
    },
  };

  const newPropertyOf = (toolArguments: ToolArguments, properties: PropertyDefinition[]): Omit<PropertyDefinition, "id"> => {
    const name = optionalString(toolArguments, "name");
    if (name === undefined) {
      throw new NoteToolError("name is required to add a property");
    }
    return { name, type: "text", options: [], order: Math.max(0, ...properties.map(({ order }) => order)) + 1 };
  };

  const setNotebookProperty: NoteTool = {
    name: "set_notebook_property",
    title: "Add or change a property of a notebook",
    description: "Adds a property that every note in the notebook can have a value for, or changes one when property is given. Set the values with update_note.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({
      notebookId: ID_SCHEMA,
      property: { type: "string", description: "The name or id of the property to change. Omit it to add a new one" },
      name: { type: "string", description: "The name to give it" },
      type: { type: "string", enum: PROPERTY_TYPES, description: "text by default. Values that do not fit a new type are no longer shown" },
      options: { type: "array", items: { type: "string" }, description: "Every option of a select property, in order" },
      renameOption: { ...objectSchema({ from: { type: "string" }, to: { type: "string" } }, ["from", "to"]), description: "Renames one option, in the notes that have it too" },
    }, ["notebookId"]),
    prepare: async (toolArguments) => {
      const notebook = notebookOf(toolArguments);
      const { properties } = notebook.content;
      const propertyName = optionalString(toolArguments, "property");
      const current = propertyName === undefined ? newPropertyOf(toolArguments, properties) : propertyNamed(properties, propertyName);
      const definition = {
        ...current,
        name: optionalString(toolArguments, "name") ?? current.name,
        type: (toolArguments.type as PropertyType | undefined) ?? current.type,
        options: [...new Set((toolArguments.options as string[] | undefined) ?? current.options)],
      };
      const renameOption = toolArguments.renameOption as { from: string; to: string } | undefined;
      if (renameOption && (!definition.options.includes(renameOption.from) || definition.options.includes(renameOption.to))) {
        throw new NoteToolError("renameOption.from must be one of the options, and renameOption.to must not be one yet");
      }
      return {
        preview: { kind: propertyName === undefined ? "addNotebookProperty" : "changeNotebookProperty", notebookId: notebook.id, notebookName: notebook.content.name, propertyName: current.name, type: definition.type, options: definition.options },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const { id: propertyId } = await repository.saveNotebookProperty(notebook.id, definition);
          if (renameOption) {
            await repository.renamePropertyOption({ notebookId: notebook.id, propertyId, option: renameOption.from, newName: renameOption.to });
          }
          await repository.flush();
          return describeAfterChange(notebook);
        },
      };
    },
  };

  const deleteNotebookProperty: NoteTool = {
    name: "delete_notebook_property",
    title: "Delete a property of a notebook",
    description: "Deletes a property from a notebook. The values its notes have for it are no longer shown.",
    category: "trash",
    destructiveHint: true,
    inputSchema: objectSchema({ notebookId: ID_SCHEMA, property: { type: "string", description: "The name or id of the property" } }, ["notebookId", "property"]),
    prepare: async (toolArguments) => {
      const notebook = notebookOf(toolArguments);
      const property = propertyNamed(notebook.content.properties, requiredString(toolArguments, "property"));
      return {
        preview: { kind: "deleteNotebookProperty", notebookId: notebook.id, notebookName: notebook.content.name, propertyName: property.name },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          await repository.removeNotebookProperty(notebook.id, property.id);
          await repository.flush();
          return describeAfterChange(notebook);
        },
      };
    },
  };

  return [createNotebook, updateNotebook, deleteNotebook, setNotebookProperty, deleteNotebookProperty];
}
