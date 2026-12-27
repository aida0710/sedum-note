// チェックリストの項目に、チェックを付ける・外すツール。項目は、その行の文字で指す。

import type { JSONContent } from "@tiptap/core";
import { comparableText, bodyJsonOf } from "./documentJson";
import { bodyChangeTo, readMarkdown } from "./noteBodyChange";
import { DRY_RUN_SCHEMA, type NoteBodyEditor } from "./noteBodyEdit";
import { type NoteTool, NoteToolError } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { NOTE_ID_PROPERTY, objectSchema } from "./toolArguments";

const TASK_ITEM_NODE = "taskItem";

// 項目の 1 行目（子の項目を含まない）の文字。
const taskLine = (item: JSONContent): string => comparableText(item.content?.[0] ?? {}).trim();

function taskLinesIn(node: JSONContent): string[] {
  return [...(node.type === TASK_ITEM_NODE ? [taskLine(node)] : []), ...(node.content ?? []).flatMap(taskLinesIn)];
}

function withTasksChecked(node: JSONContent, lines: ReadonlySet<string>, checked: boolean): JSONContent {
  const content = node.content?.map((child) => withTasksChecked(child, lines, checked));
  const isWanted = node.type === TASK_ITEM_NODE && lines.has(taskLine(node));
  return { ...node, ...(content ? { content } : {}), ...(isWanted ? { attrs: { ...node.attrs, checked } } : {}) };
}

export function taskCheckTool({ noteOf, exportContext, importContext }: NoteToolContext, editNoteBody: NoteBodyEditor): NoteTool {
  // AI は、読んだ Markdown の行（「- [ ] **牛乳**」など）のまま渡すことがあるので、書式を外した文字でも探す。
  const plainLineOf = async (task: string): Promise<string> => {
    const { blocks } = await readMarkdown(task, importContext, "drop");
    return taskLinesIn({ content: blocks })[0] ?? comparableText({ content: blocks }).trim();
  };
  return {
    name: "check_tasks",
    title: "Check or uncheck checklist items",
    description: "Checks or unchecks the items of a note's checklists that have exactly the given text. The items inside them are not touched.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({
      ...NOTE_ID_PROPERTY,
      tasks: { type: "array", items: { type: "string" }, description: "The text of each item, without the box" },
      checked: { type: "boolean", description: "true checks the items, false unchecks them" },
      dryRun: DRY_RUN_SCHEMA,
    }, ["noteId", "tasks", "checked"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      const tasks = toolArguments.tasks as string[];
      const checked = toolArguments.checked as boolean;
      const document = bodyJsonOf(note.body);
      const lines = taskLinesIn(document);
      const wantedLines = await Promise.all(tasks.map(async (task) => (lines.includes(task.trim()) ? task.trim() : plainLineOf(task))));
      const problems = wantedLines.flatMap((line, index) => {
        const count = lines.filter((candidate) => candidate === line).length;
        return count === 1 ? [] : [count === 0 ? `there is no checklist item ${JSON.stringify(tasks[index])}` : `${count} checklist items read ${JSON.stringify(tasks[index])}; use edit_note_text with the lines around it`];
      });
      if (problems.length > 0) {
        throw new NoteToolError(problems.join("; "));
      }
      return editNoteBody({
        note,
        toolArguments,
        preview: (described) => ({ kind: "checkTasks", ...described, taskCount: wantedLines.length, checked }),
        createChange: async () => bodyChangeTo({ body: note.body, newDocument: withTasksChecked(document, new Set(wantedLines), checked), exportContext }),
      });
    },
  };
}
